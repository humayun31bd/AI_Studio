import type { Network } from '@ams/domain';

export interface Tokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number; // epoch ms
  /** Provider specific: e.g. Facebook page id, IG user id, YouTube channel id. */
  [k: string]: unknown;
}

export interface PublishMedia {
  type: 'image' | 'video';
  /** Public, signed URL (expires) for pull-based APIs. */
  url: string;
  /** Local path for push uploads (YouTube, TikTok FILE_UPLOAD, Facebook video). */
  path: string;
  mime: string;
  size: number;
  name: string;
}

export interface PublishInput {
  text: string;
  title?: string;
  firstComment?: string;
  media: PublishMedia[];
  aiGenerated: boolean;
}

export interface PublishResult {
  externalId: string;
  url?: string;
  /** Non-fatal issues (e.g. first comment failed). */
  notes?: string[];
}

export interface Metrics {
  views?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  clicks?: number;
  watchTimeS?: number;
}

export interface AccountRef {
  provider: Network;
  externalId: string;
  tokens: Tokens;
}

/** Thrown for errors that will never succeed on retry (bad content, revoked token). */
export class PermanentError extends Error {
  constructor(message: string, public code = 'permanent') {
    super(message);
  }
}

export interface ChannelProvider {
  network: Network;
  publish(acc: AccountRef, input: PublishInput): Promise<PublishResult>;
  metrics(acc: AccountRef, externalPostId: string): Promise<Metrics>;
  /** Refresh tokens if needed; return new tokens or null if unchanged. */
  refresh?(acc: AccountRef): Promise<Tokens | null>;
}
