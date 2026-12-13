import { http, sleep } from './http';
import { PermanentError, type AccountRef, type ChannelProvider, type Metrics, type PublishInput, type PublishResult } from './types';

/**
 * Facebook Pages + Instagram (Business/Creator) via the Meta Graph API.
 * Tokens: { accessToken: <page token>, pageId, igUserId? }. Page tokens from a
 * long-lived user token do not expire while the user keeps the app.
 */
/** Read at call time so admin Settings changes apply without restart. */
export const graphVersion = () => process.env.META_GRAPH_VERSION || 'v23.0';
export const GRAPH_VERSION = 'v23.0';
const G = () => `https://graph.facebook.com/${graphVersion()}`;
const GV = () => `https://graph-video.facebook.com/${graphVersion()}`;

async function firstComment(objectId: string, token: string, msg?: string): Promise<string[]> {
  if (!msg?.trim()) return [];
  try {
    await http(`${G()}/${objectId}/comments`, { method: 'POST', form: { message: msg, access_token: token } });
    return [];
  } catch (e) {
    return [`first comment failed: ${(e as Error).message}`];
  }
}

export const facebook: ChannelProvider = {
  network: 'facebook',
  async publish(acc: AccountRef, p: PublishInput): Promise<PublishResult> {
    const token = acc.tokens.accessToken;
    const page = acc.externalId;
    const videos = p.media.filter((m) => m.type === 'video');
    const images = p.media.filter((m) => m.type === 'image');
    let postId: string;
    if (videos[0]) {
      const { data } = await http<{ id: string }>(`${GV()}/${page}/videos`, {
        method: 'POST',
        form: { file_url: videos[0].url, description: p.text, title: p.title, access_token: token },
      });
      postId = data.id;
      return { externalId: postId, url: `https://www.facebook.com/${page}/videos/${postId}`, notes: await firstComment(postId, token, p.firstComment) };
    }
    if (images.length === 1) {
      const { data } = await http<{ id: string; post_id?: string }>(`${G()}/${page}/photos`, {
        method: 'POST',
        form: { url: images[0]!.url, caption: p.text, access_token: token },
      });
      postId = data.post_id ?? data.id;
    } else if (images.length > 1) {
      const ids: string[] = [];
      for (const img of images) {
        const { data } = await http<{ id: string }>(`${G()}/${page}/photos`, { method: 'POST', form: { url: img.url, published: 'false', access_token: token } });
        ids.push(data.id);
      }
      const form: Record<string, string> = { message: p.text, access_token: token };
      ids.forEach((id, i) => (form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id })));
      postId = (await http<{ id: string }>(`${G()}/${page}/feed`, { method: 'POST', form })).data.id;
    } else {
      postId = (await http<{ id: string }>(`${G()}/${page}/feed`, { method: 'POST', form: { message: p.text, access_token: token } })).data.id;
    }
    return { externalId: postId, url: `https://www.facebook.com/${postId}`, notes: await firstComment(postId, token, p.firstComment) };
  },
  async metrics(acc, id): Promise<Metrics> {
    const token = acc.tokens.accessToken;
    const { data } = await http<any>(`${G()}/${id}?fields=shares,comments.summary(true).limit(0),reactions.summary(true).limit(0)&access_token=${encodeURIComponent(token)}`);
    const m: Metrics = { likes: data.reactions?.summary?.total_count ?? 0, comments: data.comments?.summary?.total_count ?? 0, shares: data.shares?.count ?? 0 };
    try {
      const ins = await http<any>(`${G()}/${id}/insights?metric=post_impressions_unique,post_clicks&access_token=${encodeURIComponent(token)}`);
      for (const row of ins.data.data ?? []) {
        if (row.name === 'post_impressions_unique') m.reach = row.values?.[0]?.value ?? 0;
        if (row.name === 'post_clicks') m.clicks = row.values?.[0]?.value ?? 0;
      }
    } catch {
      /* insights need read_insights; basic counts are enough */
    }
    return m;
  },
};

async function igContainer(ig: string, token: string, params: Record<string, string | undefined>) {
  return (await http<{ id: string }>(`${G()}/${ig}/media`, { method: 'POST', form: { ...params, access_token: token } })).data.id;
}

/** Video containers process asynchronously: poll until FINISHED (max ~10 min, then retry later). */
async function igWait(container: string, token: string) {
  for (let i = 0; i < 60; i++) {
    const { data } = await http<{ status_code?: string; status?: string }>(`${G()}/${container}?fields=status_code,status&access_token=${encodeURIComponent(token)}`);
    if (data.status_code === 'FINISHED' || data.status_code === 'PUBLISHED') return;
    if (data.status_code === 'ERROR' || data.status_code === 'EXPIRED') throw new PermanentError(`Instagram processing ${data.status_code}: ${data.status ?? ''}`);
    await sleep(10_000);
  }
  throw new Error('Instagram media still processing');
}

export const instagram: ChannelProvider = {
  network: 'instagram',
  async publish(acc, p) {
    const token = acc.tokens.accessToken;
    const ig = acc.externalId;
    let creation: string;
    if (p.media.length > 1) {
      const children: string[] = [];
      for (const m of p.media) {
        const id = await igContainer(ig, token, m.type === 'video' ? { media_type: 'VIDEO', video_url: m.url, is_carousel_item: 'true' } : { image_url: m.url, is_carousel_item: 'true' });
        if (m.type === 'video') await igWait(id, token);
        children.push(id);
      }
      creation = await igContainer(ig, token, { media_type: 'CAROUSEL', children: children.join(','), caption: p.text });
    } else {
      const m = p.media[0];
      if (!m) throw new PermanentError('Instagram needs media');
      creation =
        m.type === 'video'
          ? await igContainer(ig, token, { media_type: 'REELS', video_url: m.url, caption: p.text, share_to_feed: 'true' })
          : await igContainer(ig, token, { image_url: m.url, caption: p.text });
    }
    await igWait(creation, token);
    const { data } = await http<{ id: string }>(`${G()}/${ig}/media_publish`, { method: 'POST', form: { creation_id: creation, access_token: token } });
    let url: string | undefined;
    try {
      url = (await http<{ permalink?: string }>(`${G()}/${data.id}?fields=permalink&access_token=${encodeURIComponent(token)}`)).data.permalink;
    } catch {
      /* optional */
    }
    return { externalId: data.id, url, notes: await firstComment(data.id, token, p.firstComment) };
  },
  async metrics(acc, id) {
    const token = acc.tokens.accessToken;
    const m: Metrics = {};
    try {
      const { data } = await http<any>(`${G()}/${id}/insights?metric=reach,likes,comments,shares,saved,views&access_token=${encodeURIComponent(token)}`);
      for (const row of data.data ?? []) {
        const v = row.values?.[0]?.value ?? row.total_value?.value ?? 0;
        if (row.name === 'saved') m.saves = v;
        else (m as Record<string, number>)[row.name] = v;
      }
    } catch {
      const { data } = await http<any>(`${G()}/${id}?fields=like_count,comments_count&access_token=${encodeURIComponent(token)}`);
      m.likes = data.like_count ?? 0;
      m.comments = data.comments_count ?? 0;
    }
    return m;
  },
};

/** API-published posts in the last 24h (limit 100). */
export async function instagramPublishingUsage(igUserId: string, token: string): Promise<number | null> {
  try {
    const { data } = await http<any>(`${G()}/${igUserId}/content_publishing_limit?fields=quota_usage&access_token=${encodeURIComponent(token)}`);
    return data.data?.[0]?.quota_usage ?? null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------ OAuth (Meta) */

export const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'pages_read_user_content',
  'read_insights',
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_insights',
  'instagram_manage_comments',
  'business_management',
];

export function metaAuthUrl(redirectUri: string, state: string) {
  const u = new URL(`https://www.facebook.com/${graphVersion()}/dialog/oauth`);
  u.searchParams.set('client_id', process.env.META_APP_ID ?? '');
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  u.searchParams.set('scope', META_SCOPES.join(','));
  u.searchParams.set('response_type', 'code');
  return u.toString();
}

export interface DiscoveredAccount {
  provider: 'facebook' | 'instagram' | 'youtube' | 'tiktok';
  externalId: string;
  name: string;
  handle?: string;
  tokens: Record<string, unknown> & { accessToken: string };
  expiresAt?: Date | null;
}

/** code -> long-lived user token -> every Page (+ linked IG business account). */
export async function metaExchange(code: string, redirectUri: string): Promise<DiscoveredAccount[]> {
  const id = process.env.META_APP_ID ?? '', secret = process.env.META_APP_SECRET ?? '';
  const short = await http<{ access_token: string }>(
    `${G()}/oauth/access_token?client_id=${id}&client_secret=${secret}&redirect_uri=${encodeURIComponent(redirectUri)}&code=${encodeURIComponent(code)}`,
  );
  const long = await http<{ access_token: string }>(
    `${G()}/oauth/access_token?grant_type=fb_exchange_token&client_id=${id}&client_secret=${secret}&fb_exchange_token=${encodeURIComponent(short.data.access_token)}`,
  );
  const pages = await http<{ data: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }[] }>(
    `${G()}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(long.data.access_token)}`,
  );
  const out: DiscoveredAccount[] = [];
  for (const p of pages.data.data) {
    out.push({ provider: 'facebook', externalId: p.id, name: p.name, tokens: { accessToken: p.access_token, pageId: p.id } });
    if (p.instagram_business_account) {
      const ig = p.instagram_business_account;
      out.push({ provider: 'instagram', externalId: ig.id, name: ig.username ? `@${ig.username}` : `${p.name} (Instagram)`, handle: ig.username, tokens: { accessToken: p.access_token, pageId: p.id, igUserId: ig.id } });
    }
  }
  return out;
}
