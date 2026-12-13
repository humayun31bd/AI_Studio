import type { Network } from '@ams/domain';
import type { ChannelProvider } from './types';
import { facebook, instagram } from './meta';
import { youtube } from './youtube';
import { tiktok } from './tiktok';
import { testChannel } from './test-channel';

export * from './types';
export * from './crypto';
export * from './storage';
export * from './settings';
export { http } from './http';
export { facebook, instagram, instagramPublishingUsage, metaAuthUrl, metaExchange, META_SCOPES, GRAPH_VERSION, graphVersion, type DiscoveredAccount } from './meta';
export { youtube, googleAuthUrl, googleExchange, YT_SCOPES } from './youtube';
export { tiktok, tiktokAuthUrl, tiktokExchange, tiktokAudited, chunkPlan, TT_SCOPES } from './tiktok';
export { testChannel } from './test-channel';

export const PROVIDERS: Record<Network, ChannelProvider> = { facebook, instagram, youtube, tiktok, test: testChannel };

/** Which OAuth apps are configured (Admin integrations + Connect buttons). */
export function oauthConfigured() {
  return {
    meta: !!process.env.META_APP_ID && !!process.env.META_APP_SECRET,
    google: !!(process.env.GOOGLE_CLIENT_ID ?? process.env.AUTH_GOOGLE_ID) && !!(process.env.GOOGLE_CLIENT_SECRET ?? process.env.AUTH_GOOGLE_SECRET),
    tiktok: !!process.env.TIKTOK_CLIENT_KEY && !!process.env.TIKTOK_CLIENT_SECRET,
  };
}
export * from './inbox'; 
