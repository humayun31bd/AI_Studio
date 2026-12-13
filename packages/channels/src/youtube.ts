import { readFile } from 'node:fs/promises';
import { http } from './http';
import { PermanentError, type ChannelProvider, type Tokens } from './types';
import type { DiscoveredAccount } from './meta';

/** YouTube Data API v3. Tokens: { accessToken, refreshToken, expiresAt }. Quota: 10,000 units/day, upload = 1,600. */
export const YT_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly'];

export function googleAuthUrl(redirectUri: string, state: string) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID ?? process.env.AUTH_GOOGLE_ID ?? '');
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', YT_SCOPES.join(' '));
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('state', state);
  return u.toString();
}

const gid = () => process.env.GOOGLE_CLIENT_ID ?? process.env.AUTH_GOOGLE_ID ?? '';
const gsecret = () => process.env.GOOGLE_CLIENT_SECRET ?? process.env.AUTH_GOOGLE_SECRET ?? '';

export async function googleExchange(code: string, redirectUri: string): Promise<DiscoveredAccount[]> {
  const { data: t } = await http<{ access_token: string; refresh_token?: string; expires_in: number }>('https://oauth2.googleapis.com/token', {
    method: 'POST',
    form: { code, client_id: gid(), client_secret: gsecret(), redirect_uri: redirectUri, grant_type: 'authorization_code' },
  });
  const { data } = await http<{ items?: { id: string; snippet: { title: string; customUrl?: string } }[] }>('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { authorization: `Bearer ${t.access_token}` },
  });
  const expiresAt = Date.now() + t.expires_in * 1000;
  return (data.items ?? []).map((c) => ({
    provider: 'youtube' as const,
    externalId: c.id,
    name: c.snippet.title,
    handle: c.snippet.customUrl,
    tokens: { accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt },
    expiresAt: null, // refresh token keeps it alive
  }));
}

async function refresh(tokens: Tokens): Promise<Tokens | null> {
  if (tokens.expiresAt && tokens.expiresAt > Date.now() + 120_000) return null;
  if (!tokens.refreshToken) throw new PermanentError('YouTube token expired: reconnect the channel', 'auth');
  const { data } = await http<{ access_token: string; expires_in: number }>('https://oauth2.googleapis.com/token', {
    method: 'POST',
    form: { client_id: gid(), client_secret: gsecret(), refresh_token: tokens.refreshToken, grant_type: 'refresh_token' },
  });
  return { ...tokens, accessToken: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
}

export const youtube: ChannelProvider = {
  network: 'youtube',
  refresh: (acc) => refresh(acc.tokens),
  async publish(acc, p) {
    const v = p.media.find((m) => m.type === 'video');
    if (!v) throw new PermanentError('YouTube needs a video');
    const meta = {
      snippet: { title: (p.title || p.text.split('\n')[0] || 'Video').slice(0, 100), description: p.text.slice(0, 5000), categoryId: '22' },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false, containsSyntheticMedia: p.aiGenerated },
    };
    const init = await http('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      json: meta,
      headers: { authorization: `Bearer ${acc.tokens.accessToken}`, 'x-upload-content-type': v.mime, 'x-upload-content-length': String(v.size) },
    });
    const loc = init.res.headers.get('location');
    if (!loc) throw new Error('YouTube did not return an upload URL');
    const body = await readFile(v.path);
    const { data } = await http<{ id: string; status?: { privacyStatus?: string } }>(loc, {
      method: 'PUT',
      body,
      headers: { 'content-type': v.mime, 'content-length': String(body.length) },
      signal: AbortSignal.timeout(30 * 60_000),
    });
    const notes = data.status?.privacyStatus && data.status.privacyStatus !== 'public' ? [`YouTube set privacy to ${data.status.privacyStatus} (API project not yet audited)`] : [];
    return { externalId: data.id, url: `https://youtu.be/${data.id}`, notes };
  },
  async metrics(acc, id) {
    const { data } = await http<any>(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(id)}`, {
      headers: { authorization: `Bearer ${acc.tokens.accessToken}` },
    });
    const s = data.items?.[0]?.statistics ?? {};
    return { views: Number(s.viewCount ?? 0), likes: Number(s.likeCount ?? 0), comments: Number(s.commentCount ?? 0) };
  },
};
