import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { prisma } from '@ams/db';
import { applySettings } from '@ams/channels';
import { handleTelegramUpdate, telegramSecret } from '@/lib/telegram';

export const runtime = 'nodejs';

/** Telegram bot webhook. Telegram sends our secret in X-Telegram-Bot-Api-Secret-Token. */
export async function POST(req: Request) {
  await applySettings(prisma).catch(() => null);
  const got = Buffer.from(req.headers.get('x-telegram-bot-api-secret-token') ?? '');
  const want = Buffer.from(telegramSecret());
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new NextResponse('forbidden', { status: 403 });
  const update = await req.json().catch(() => null);
  // always 200 so Telegram does not retry forever on our errors
  await handleTelegramUpdate(update).catch(() => null);
  return NextResponse.json({ ok: true });
}
