import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@ams/db';
import { elevenlabs } from '@ams/ai';
import { getActor } from '@/lib/session';

export const runtime = 'nodejs';
export const maxDuration = 300;

const staff = async () => {
  const a = await getActor();
  return a && !a.clientId ? a : null;
};
const fail = (e: unknown) => {
  const status = e instanceof elevenlabs.ElevenLabsError ? e.status : e instanceof z.ZodError ? 400 : 500;
  return NextResponse.json({ error: e instanceof Error ? e.message : 'error' }, { status: status >= 400 && status < 600 ? status : 502 });
};

/** GET: voices + remaining credits. */
export async function GET() {
  if (!(await staff())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!elevenlabs.elevenlabsConfigured()) return NextResponse.json({ configured: false, voices: [] });
  try {
    const [voices, sub] = await Promise.all([elevenlabs.listVoices(), elevenlabs.subscription().catch(() => null)]);
    return NextResponse.json({ configured: true, voices, subscription: sub, models: elevenlabs.TTS_MODELS });
  } catch (e) { return fail(e); }
}

const Body = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tts'), text: z.string().min(1).max(5000), voiceId: z.string().min(1), modelId: z.string().optional(), languageCode: z.string().optional(), stability: z.number().min(0).max(1).optional(), similarity: z.number().min(0).max(1).optional(), style: z.number().min(0).max(1).optional(), speed: z.number().min(0.7).max(1.2).optional() }),
  z.object({ kind: z.literal('sfx'), text: z.string().min(1).max(500), durationSeconds: z.number().min(0.5).max(22).optional() }),
  z.object({ kind: z.literal('music'), prompt: z.string().min(1).max(2000), lengthMs: z.number().min(10000).max(300000).optional() }),
]);

/** POST: generate audio (voiceover, sound effect or music). Returns audio/mpeg. */
export async function POST(req: Request) {
  const a = await staff();
  if (!a) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const b = Body.parse(await req.json());
    const audio = b.kind === 'tts' ? await elevenlabs.textToSpeech(b) : b.kind === 'sfx' ? await elevenlabs.soundEffect(b) : await elevenlabs.music(b);
    await prisma.auditLog.create({ data: { orgId: a.orgId, actorId: a.id, entity: 'elevenlabs', entityId: b.kind, action: 'generate', after: { kind: b.kind, chars: 'text' in b ? b.text.length : b.prompt.length } } });
    return new NextResponse(audio, { headers: { 'content-type': 'audio/mpeg', 'content-disposition': `inline; filename="${b.kind}-${Date.now()}.mp3"` } });
  } catch (e) { return fail(e); }
}
