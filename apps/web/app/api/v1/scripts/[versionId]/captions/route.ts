import { NextResponse } from 'next/server';
import { prisma } from '@ams/db';
import { cuesFromScript, toSrt, toVtt, voText, type ScriptBlock } from '@ams/domain';
import { getActor } from '@/lib/session';

export const runtime = 'nodejs';

/** Captions (SRT/VTT) or plain voice-over text timed from a script version. Staff only. */
export async function GET(req: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const a = await getActor();
  if (!a || a.clientId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { versionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const v = await prisma.scriptVersion.findFirst({ where: { id: versionId, orgId: a.orgId }, include: { script: true } });
  if (!v) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const fmt = new URL(req.url).searchParams.get('format') ?? 'srt';
  const blocks = v.blocks as unknown as ScriptBlock[];
  const body = fmt === 'vtt' ? toVtt(cuesFromScript(blocks)) : fmt === 'txt' ? voText(blocks) : toSrt(cuesFromScript(blocks));
  const ext = fmt === 'vtt' ? 'vtt' : fmt === 'txt' ? 'txt' : 'srt';
  const name = `${v.script.title}-v${v.n}.${ext}`;
  return new NextResponse('\ufeff' + body, {
    headers: {
      'content-type': `${ext === 'vtt' ? 'text/vtt' : 'text/plain'}; charset=utf-8`,
      'content-disposition': `attachment; filename="script-v${v.n}.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'private, no-store',
    },
  });
}
