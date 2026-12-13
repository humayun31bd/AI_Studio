import { open } from 'node:fs/promises';
import { http, sleep } from './http';
import { PermanentError, type ChannelProvider, type Tokens } from './types';
import type { DiscoveredAccount } from './meta';

/**
 * TikTok Content Posting API (Direct Post). Until the app passes TikTok's audit every
 * post must be SELF_ONLY (private); set TIKTOK_AUDITED=1 after approval.
 */
const API = 'https://open.tiktokapis.com/v2';
export const TT_SCOPES = ['user.info.basic', 'video.publish', 'video.list'];
export const tiktokAudited = () => process.env.TIKTOK_AUDITED === '1';

export function tiktokAuthUrl(redirectUri: string, state: string) {
  const u = new URL('https://www.tiktok.com/v2/auth/authorize/');
  u.searchParams.set('client_key', process.env.TIKTOK_CLIENT_KEY ?? '');
  u.searchParams.set('scope', TT_SCOPES.join(','));
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

export async function tiktokExchange(code: string, redirectUri: string): Promise<DiscoveredAccount[]> {
  const { data: t } = await http<{ access_token: string; refresh_token: string; expires_in: number; open_id: string; refresh_expires_in: number }>(`${API}/oauth/token/`, {
    method: 'POST',
    form: { client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, code, grant_type: 'authorization_code', redirect_uri: redirectUri },
  });
  const { data: u } = await http<any>(`${API}/user/info/?fields=open_id,display_name,username`, { headers: { authorization: `Bearer ${t.access_token}` } });
  const user = u.data?.user ?? {};
  return [
    {
      provider: 'tiktok',
      externalId: t.open_id,
      name: user.display_name ?? 'TikTok',
      handle: user.username,
      tokens: { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000 },
      expiresAt: new Date(Date.now() + t.refresh_expires_in * 1000),
    },
  ];
}

async function refresh(tokens: Tokens): Promise<Tokens | null> {
  if (tokens.expiresAt && tokens.expiresAt > Date.now() + 120_000) return null;
  if (!tokens.refreshToken) throw new PermanentError('TikTok token expired: reconnect', 'auth');
  const { data } = await http<{ access_token: string; refresh_token: string; expires_in: number }>(`${API}/oauth/token/`, {
    method: 'POST',
    form: { client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: tokens.refreshToken },
  });
  return { ...tokens, accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: Date.now() + data.expires_in * 1000 };
}

/** Chunk plan per TikTok rules: chunks 5-64 MB, last may be up to 128 MB; < 64 MB = single chunk. */
export function chunkPlan(size: number, chunk = 10 * 1024 * 1024) {
  if (size <= 64 * 1024 * 1024) return { chunkSize: size, count: 1 };
  const count = Math.floor(size / chunk);
  return { chunkSize: chunk, count };
}

async function waitPublished(token: string, publishId: string) {
  for (let i = 0; i < 40; i++) {
    const { data } = await http<any>(`${API}/post/publish/status/fetch/`, { method: 'POST', json: { publish_id: publishId }, headers: { authorization: `Bearer ${token}` } });
    const st = data.data?.status;
    if (st === 'PUBLISH_COMPLETE') return (data.data?.publicaly_available_post_id?.[0] as string | undefined) ?? publishId;
    if (st === 'FAILED') throw new PermanentError(`TikTok publish failed: ${data.data?.fail_reason ?? 'unknown'}`);
    if (st === 'SEND_TO_USER_INBOX') return publishId;
    await sleep(6000);
  }
  return publishId; // still processing: treat as sent, metrics will resolve later
}

export const tiktok: ChannelProvider = {
  network: 'tiktok',
  refresh: (acc) => refresh(acc.tokens),
  async publish(acc, p) {
    const token = acc.tokens.accessToken;
    const auth = { authorization: `Bearer ${token}` };
    const privacy = tiktokAudited() ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY';
    const notes = tiktokAudited() ? [] : ['TikTok app not audited: posted as private (SELF_ONLY)'];
    const video = p.media.find((m) => m.type === 'video');
    if (video) {
      const plan = chunkPlan(video.size);
      const { data } = await http<any>(`${API}/post/publish/video/init/`, {
        method: 'POST',
        headers: auth,
        json: {
          post_info: { title: p.text.slice(0, 2200), privacy_level: privacy, disable_comment: false, is_aigc: p.aiGenerated },
          source_info: { source: 'FILE_UPLOAD', video_size: video.size, chunk_size: plan.chunkSize, total_chunk_count: plan.count },
        },
      });
      const uploadUrl = data.data?.upload_url as string;
      const publishId = data.data?.publish_id as string;
      const fh = await open(video.path, 'r');
      try {
        for (let i = 0; i < plan.count; i++) {
          const start = i * plan.chunkSize;
          const end = i === plan.count - 1 ? video.size - 1 : start + plan.chunkSize - 1;
          const buf = Buffer.alloc(end - start + 1);
          await fh.read(buf, 0, buf.length, start);
          await http(uploadUrl, { method: 'PUT', body: buf, headers: { 'content-type': video.mime, 'content-range': `bytes ${start}-${end}/${video.size}`, 'content-length': String(buf.length) }, signal: AbortSignal.timeout(10 * 60_000) });
        }
      } finally {
        await fh.close();
      }
      const id = await waitPublished(token, publishId);
      return { externalId: id, notes };
    }
    const photos = p.media.filter((m) => m.type === 'image');
    if (!photos.length) throw new PermanentError('TikTok needs a video or photos');
    const { data } = await http<any>(`${API}/post/publish/content/init/`, {
      method: 'POST',
      headers: auth,
      json: {
        post_info: { title: p.title?.slice(0, 90), description: p.text.slice(0, 4000), privacy_level: privacy, is_aigc: p.aiGenerated },
        source_info: { source: 'PULL_FROM_URL', photo_images: photos.map((x) => x.url), photo_cover_index: 0 },
        post_mode: 'DIRECT_POST',
        media_type: 'PHOTO',
      },
    });
    return { externalId: await waitPublished(token, data.data?.publish_id), notes: [...notes, 'TikTok photo posts pull from a verified domain (APP_URL)'] };
  },
  async metrics(acc, id) {
    const { data } = await http<any>(`${API}/video/query/?fields=id,view_count,like_count,comment_count,share_count`, {
      method: 'POST',
      headers: { authorization: `Bearer ${acc.tokens.accessToken}` },
      json: { filters: { video_ids: [id] } },
    });
    const v = data.data?.videos?.[0] ?? {};
    return { views: v.view_count ?? 0, likes: v.like_count ?? 0, comments: v.comment_count ?? 0, shares: v.share_count ?? 0 };
  },
};
