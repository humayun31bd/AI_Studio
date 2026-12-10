import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@ams/db';

/** Public dynamic QR / short link redirect with scan logging (IP is hashed, never stored raw). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(code)) return new NextResponse('Not found', { status: 404 });
  const link = await prisma.shortLink.findUnique({ where: { code } });
  if (!link) return new NextResponse('Not found', { status: 404 });
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const salt = process.env.AUTH_SECRET ?? '';
  await prisma.linkEvent.create({
    data: {
      orgId: link.orgId,
      linkId: link.id,
      kind: req.nextUrl.searchParams.get('s') === 'qr' ? 'scan' : 'click',
      ua: req.headers.get('user-agent')?.slice(0, 300) ?? null,
      ipHash: ip ? createHash('sha256').update(salt + ip).digest('hex').slice(0, 32) : null,
      city: req.headers.get('x-vercel-ip-city') ?? req.headers.get('cf-ipcity') ?? null,
    },
  });
  const target = new URL(link.targetUrl);
  for (const [k, v] of Object.entries((link.utm ?? {}) as Record<string, string>)) target.searchParams.set(k, v);
  return NextResponse.redirect(target, 302);
}
