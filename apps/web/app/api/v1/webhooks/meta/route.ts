import { NextResponse } from 'next/server';
import { prisma, enqueueJob } from '@ams/db';
import { applySettings, parseMetaWebhook, parseWhatsAppStatuses, verifyMetaSignature } from '@ams/channels';

export const runtime = 'nodejs';

/**
 * Meta webhook for Page (feed + Messenger), Instagram and WhatsApp Cloud API.
 * GET = subscription handshake (hub.verify_token = META_WEBHOOK_VERIFY_TOKEN).
 * POST = signed with the app secret (X-Hub-Signature-256); events are queued, never processed inline.
 */
export async function GET(req: Request) {
  await applySettings(prisma).catch(() => null);
  const u = new URL(req.url).searchParams;
  const want = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (u.get('hub.mode') === 'subscribe' && want && u.get('hub.verify_token') === want) return new NextResponse(u.get('hub.challenge') ?? '', { status: 200, headers: { 'content-type': 'text/plain' } });
  return new NextResponse('forbidden', { status: 403 });
}

export async function POST(req: Request) {
  await applySettings(prisma).catch(() => null);
  const raw = await req.text();
  if (raw.length > 1_000_000) return new NextResponse('too large', { status: 413 });
  if (!verifyMetaSignature(raw, req.headers.get('x-hub-signature-256'), process.env.META_APP_SECRET)) return new NextResponse('bad signature', { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse('bad json', { status: 400 });
  }
  const events = parseMetaWebhook(body);
  if (events.length) await enqueueJob(prisma, 'inbox', 'ingest', { events });
  if (parseWhatsAppStatuses(body).length) await enqueueJob(prisma, 'inbox', 'statuses', { body });
  return NextResponse.json({ ok: true, events: events.length });
}
