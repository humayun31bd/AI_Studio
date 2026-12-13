import { NextResponse } from 'next/server';
import { prisma } from '@ams/db';
import { elevenlabs } from '@ams/ai';
import { getActor } from '@/lib/session';

export const runtime = 'nodejs';
export const maxDuration = 300;

/** POST multipart (file, language?): transcript + SRT captions via ElevenLabs Scribe. */
export async function POST(req: Request) {
  const a = await getActor();
  if (!a || a.clientId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const fd = await req.formData();
    const file = fd.get('file');
    if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: 'file required' }, { status: 400 });
    if (file.size > 500 * 1024 * 1024) return NextResponse.json({ error: 'file too large (max 500 MB)' }, { status: 413 });
    const lang = String(fd.get('language') ?? '') || undefined;
    const r = await elevenlabs.speechToText(file, (file as File).name || 'media', lang);
    await prisma.auditLog.create({ data: { orgId: a.orgId, actorId: a.id, entity: 'elevenlabs', entityId: 'stt', action: 'transcribe', after: { bytes: file.size } } });
    return NextResponse.json({ text: r.text, language: r.language_code, srt: elevenlabs.toSrt(r.words ?? []) });
  } catch (e) {
    const status = e instanceof elevenlabs.ElevenLabsError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : 'error' }, { status });
  }
}
