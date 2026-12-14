import QRCode from 'qrcode';
import { prisma } from '@ams/db';
import { getActor } from '@/lib/session';

export const runtime = 'nodejs';

/** QR image export for a short link: /api/v1/qr/{code}?format=png|svg&size=1024. Staff only, own org. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const actor = await getActor();
  if (!actor) return new Response('unauthorized', { status: 401 });
  if (actor.clientId) return new Response('forbidden', { status: 403 });
  const { code } = await params;
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(code)) return new Response('not found', { status: 404 });
  const link = await prisma.shortLink.findFirst({ where: { code, orgId: actor.orgId } });
  if (!link) return new Response('not found', { status: 404 });

  const url = new URL(req.url);
  const format = url.searchParams.get('format') === 'svg' ? 'svg' : 'png';
  const size = Math.min(4096, Math.max(128, Number(url.searchParams.get('size')) || 1024));
  const base = (process.env.APP_URL ?? url.origin).replace(/\/$/, '');
  const target = `${base}/q/${code}?s=qr`;
  const opts = { errorCorrectionLevel: 'M' as const, margin: 2, width: size };
  const headers = {
    'content-disposition': `attachment; filename="qr-${code}.${format}"`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  };
  if (format === 'svg') {
    const svg = await QRCode.toString(target, { ...opts, type: 'svg' });
    return new Response(svg, { headers: { ...headers, 'content-type': 'image/svg+xml' } });
  }
  const png = await QRCode.toBuffer(target, { ...opts, type: 'png' });
  return new Response(new Uint8Array(png), { headers: { ...headers, 'content-type': 'image/png' } });
}
