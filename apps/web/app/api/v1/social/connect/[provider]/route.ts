import { NextResponse } from 'next/server';
import { metaAuthUrl, googleAuthUrl, tiktokAuthUrl, signState, appUrl, oauthConfigured } from '@ams/channels';
import { getActor } from '@/lib/session';
import { loadIntegrations } from '@/lib/integrations';

export const runtime = 'nodejs';

const AUTH = { meta: metaAuthUrl, google: googleAuthUrl, tiktok: tiktokAuthUrl } as const;

/** Start OAuth: /api/v1/social/connect/meta?client=<uuid>&locale=bn */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const actor = await getActor();
  if (!actor || actor.clientId) return new Response('forbidden', { status: 403 });
  const { provider } = await params;
  if (!(provider in AUTH)) return new Response('unknown provider', { status: 404 });
  const p = provider as keyof typeof AUTH;
  await loadIntegrations();
  if (!oauthConfigured()[p]) return new Response(`${p} app keys are not set: Admin > Settings: Social`, { status: 400 });
  const url = new URL(req.url);
  const client = url.searchParams.get('client') ?? '';
  const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'bn';
  if (!/^[0-9a-f-]{36}$/.test(client)) return new Response('pick a client first', { status: 400 });
  const state = signState({ org: actor.orgId, user: actor.id, client, locale, p });
  return NextResponse.redirect(AUTH[p](`${appUrl()}/api/v1/social/callback/${p}`, state));
}
