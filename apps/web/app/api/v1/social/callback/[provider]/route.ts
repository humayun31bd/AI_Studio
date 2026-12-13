import { NextResponse } from 'next/server';
import { metaExchange, googleExchange, tiktokExchange, verifyState, appUrl } from '@ams/channels';
import { getActor } from '@/lib/session';
import { saveDiscovered } from '@/lib/social';
import { loadIntegrations } from '@/lib/integrations';

export const runtime = 'nodejs';

const EXCHANGE = { meta: metaExchange, google: googleExchange, tiktok: tiktokExchange } as const;

/** OAuth callback: exchange code, store encrypted tokens for every discovered page/channel. */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  await loadIntegrations();
  const url = new URL(req.url);
  const state = verifyState(url.searchParams.get('state') ?? '');
  const locale = state?.locale === 'en' ? 'en' : 'bn';
  const back = (q: string) => NextResponse.redirect(`${appUrl()}/${locale}/studio/social/accounts?${q}`);
  if (!state || state.p !== provider || !(provider in EXCHANGE)) return back('error=' + encodeURIComponent('invalid or expired login, try again'));
  const actor = await getActor();
  if (!actor || actor.id !== state.user || actor.orgId !== state.org) return back('error=' + encodeURIComponent('session changed, log in again'));
  const err = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (err) return back('error=' + encodeURIComponent(err));
  try {
    const found = await EXCHANGE[provider as keyof typeof EXCHANGE](url.searchParams.get('code') ?? '', `${appUrl()}/api/v1/social/callback/${provider}`);
    if (!found.length) return back('error=' + encodeURIComponent('no pages/channels found on this login'));
    const n = await saveDiscovered(actor, state.client!, found);
    return back(`connected=${n}`);
  } catch (e) {
    return back('error=' + encodeURIComponent((e as Error).message.slice(0, 300)));
  }
}
