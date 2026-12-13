import { createHmac, timingSafeEqual } from 'node:crypto';
import { http } from './http';
import { graphVersion } from './meta';
import { PermanentError, type Tokens } from './types';

/**
 * Unified inbox transport (roadmap step 4): normalise incoming webhooks / polls into
 * InboundEvent, and send replies. No DB here.
 */
export type InboxNet = 'facebook' | 'instagram' | 'youtube' | 'whatsapp' | 'test';

export interface InboundEvent {
  provider: InboxNet;
  /** Page id / IG user id / WhatsApp phone_number_id / YouTube channel id (= ChannelAccount.externalId). */
  accountExternalId: string;
  kind: 'comment' | 'dm';
  /** Conversation key: root comment id for comments, customer id for DMs. */
  threadKey: string;
  /** Unique message id from the network (dedupe). */
  messageId: string;
  /** Post the comment belongs to (comments only). */
  postId?: string;
  /** Id to reply to (comment id; for DMs the customer id). */
  replyTo: string;
  from: { id: string; name?: string; handle?: string };
  text: string;
  at: Date;
  /** Our own outgoing messages echoed back by the network. */
  echo?: boolean;
  attachments?: { type: string; url?: string }[];
}

/** X-Hub-Signature-256 check with the Meta app secret. */
export function verifyMetaSignature(raw: string | Buffer, header: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const want = createHmac('sha256', secret).update(raw).digest();
  const got = Buffer.from(header.slice(7), 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}

const at = (t: unknown) => (typeof t === 'number' ? new Date(t > 1e12 ? t : t * 1000) : typeof t === 'string' ? new Date(/^\d+$/.test(t) ? Number(t) * 1000 : t) : new Date());

/** Parse a Meta webhook body (Page feed + Messenger, Instagram comments + DMs, WhatsApp). */
export function parseMetaWebhook(body: any): InboundEvent[] {
  const out: InboundEvent[] = [];
  const obj = body?.object;
  for (const entry of body?.entry ?? []) {
    const acct = String(entry.id ?? '');
    // Messenger / Instagram DMs
    for (const m of entry.messaging ?? []) {
      if (!m.message || m.message.is_deleted) continue;
      const provider: InboxNet = obj === 'instagram' ? 'instagram' : 'facebook';
      const echo = !!m.message.is_echo;
      const customer = String(echo ? m.recipient?.id : m.sender?.id);
      out.push({
        provider,
        accountExternalId: acct,
        kind: 'dm',
        threadKey: `dm:${customer}`,
        messageId: String(m.message.mid),
        replyTo: customer,
        from: { id: String(m.sender?.id) },
        text: String(m.message.text ?? ''),
        at: at(m.timestamp),
        echo,
        attachments: (m.message.attachments ?? []).map((a: any) => ({ type: String(a.type), url: a.payload?.url })),
      });
    }
    for (const ch of entry.changes ?? []) {
      const v = ch.value ?? {};
      // Facebook page feed comments
      if (obj === 'page' && ch.field === 'feed' && v.item === 'comment' && v.verb === 'add') {
        const root = v.parent_id && v.parent_id !== v.post_id ? String(v.parent_id) : String(v.comment_id);
        out.push({
          provider: 'facebook',
          accountExternalId: acct,
          kind: 'comment',
          threadKey: `c:${root}`,
          messageId: String(v.comment_id),
          postId: v.post_id ? String(v.post_id) : undefined,
          replyTo: root,
          from: { id: String(v.from?.id ?? ''), name: v.from?.name },
          text: String(v.message ?? ''),
          at: at(v.created_time),
          echo: v.from?.id && String(v.from.id) === acct,
        });
      }
      // Instagram comments
      if (obj === 'instagram' && (ch.field === 'comments' || ch.field === 'live_comments')) {
        const root = v.parent_id ? String(v.parent_id) : String(v.id);
        out.push({
          provider: 'instagram',
          accountExternalId: acct,
          kind: 'comment',
          threadKey: `c:${root}`,
          messageId: String(v.id),
          postId: v.media?.id ? String(v.media.id) : undefined,
          replyTo: root,
          from: { id: String(v.from?.id ?? ''), handle: v.from?.username },
          text: String(v.text ?? ''),
          at: new Date(),
          echo: v.from?.id && String(v.from.id) === acct,
        });
      }
      // WhatsApp Cloud API
      if (obj === 'whatsapp_business_account' && ch.field === 'messages') {
        const phoneId = String(v.metadata?.phone_number_id ?? '');
        const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [String(c.wa_id), String(c.profile?.name ?? '')]));
        for (const m of v.messages ?? []) {
          const text = m.type === 'text' ? m.text?.body : m.type === 'button' ? m.button?.text : m.type === 'interactive' ? (m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title) : (m[m.type]?.caption ?? `[${m.type}]`);
          out.push({
            provider: 'whatsapp',
            accountExternalId: phoneId,
            kind: 'dm',
            threadKey: `wa:${m.from}`,
            messageId: String(m.id),
            replyTo: String(m.from),
            from: { id: String(m.from), name: names.get(String(m.from)), handle: `+${m.from}` },
            text: String(text ?? ''),
            at: at(m.timestamp),
            attachments: m.type !== 'text' && m[m.type]?.id ? [{ type: m.type }] : undefined,
          });
        }
      }
    }
  }
  return out;
}

/** Delivery status updates for messages we sent (WhatsApp). */
export function parseWhatsAppStatuses(body: any): { messageId: string; status: string; error?: string }[] {
  const out: { messageId: string; status: string; error?: string }[] = [];
  for (const e of body?.entry ?? []) for (const ch of e.changes ?? []) for (const s of ch.value?.statuses ?? []) out.push({ messageId: String(s.id), status: String(s.status), error: s.errors?.[0]?.title });
  return out;
}

const G = () => `https://graph.facebook.com/${graphVersion()}`;

/** Send a reply. Returns the network message id. */
export async function sendReply(provider: InboxNet, tokens: Tokens, accountExternalId: string, t: { kind: 'comment' | 'dm'; replyTo: string }, text: string): Promise<string> {
  const token = tokens.accessToken;
  if (provider === 'test') {
    if (text.includes('#fail')) throw new PermanentError('test channel: forced failure (#fail)');
    return `test-out-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
  if (provider === 'facebook') {
    if (t.kind === 'comment') return (await http<{ id: string }>(`${G()}/${t.replyTo}/comments`, { method: 'POST', form: { message: text, access_token: token } })).data.id;
    const r = await http<{ message_id: string }>(`${G()}/${accountExternalId}/messages?access_token=${encodeURIComponent(token)}`, { method: 'POST', json: { recipient: { id: t.replyTo }, messaging_type: 'RESPONSE', message: { text } } });
    return r.data.message_id;
  }
  if (provider === 'instagram') {
    if (t.kind === 'comment') return (await http<{ id: string }>(`${G()}/${t.replyTo}/replies`, { method: 'POST', form: { message: text, access_token: token } })).data.id;
    const r = await http<{ message_id: string }>(`${G()}/${accountExternalId}/messages?access_token=${encodeURIComponent(token)}`, { method: 'POST', json: { recipient: { id: t.replyTo }, message: { text } } });
    return r.data.message_id;
  }
  if (provider === 'whatsapp') {
    const wa = token || process.env.WHATSAPP_TOKEN;
    if (!wa) throw new PermanentError('WhatsApp token not configured');
    const r = await http<{ messages: { id: string }[] }>(`${G()}/${accountExternalId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${wa}` },
      json: { messaging_product: 'whatsapp', recipient_type: 'individual', to: t.replyTo, type: 'text', text: { preview_url: true, body: text } },
    });
    return r.data.messages[0]!.id;
  }
  // youtube: reply to a top-level comment
  const r = await http<{ id: string }>('https://www.googleapis.com/youtube/v3/comments?part=snippet', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    json: { snippet: { parentId: t.replyTo, textOriginal: text } },
  });
  return r.data.id;
}

/** YouTube has no comment webhook: poll recent comment threads on the channel. */
export async function pollYouTubeComments(tokens: Tokens, channelId: string, since: Date | null): Promise<InboundEvent[]> {
  const url = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&maxResults=50&order=time&textFormat=plainText`;
  const { data } = await http<any>(url, { headers: { Authorization: `Bearer ${tokens.accessToken}` } });
  const out: InboundEvent[] = [];
  for (const th of data.items ?? []) {
    const top = th.snippet?.topLevelComment;
    const all = [top, ...(th.replies?.comments ?? [])].filter(Boolean);
    for (const c of all) {
      const s = c.snippet ?? {};
      const when = new Date(s.publishedAt ?? Date.now());
      if (since && when <= since) continue;
      out.push({
        provider: 'youtube',
        accountExternalId: channelId,
        kind: 'comment',
        threadKey: `c:${th.id}`,
        messageId: String(c.id),
        postId: th.snippet?.videoId,
        replyTo: String(top?.id ?? th.id),
        from: { id: String(s.authorChannelId?.value ?? ''), name: s.authorDisplayName },
        text: String(s.textOriginal ?? s.textDisplay ?? ''),
        at: when,
        echo: s.authorChannelId?.value === channelId,
      });
    }
  }
  return out;
}

/* ---------------------------------------------------------------- Telegram */

const TG = (m: string) => {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new PermanentError('TELEGRAM_BOT_TOKEN not configured');
  return `https://api.telegram.org/bot${t}/${m}`;
};
export const telegramConfigured = () => !!process.env.TELEGRAM_BOT_TOKEN;

export async function telegramSend(chatId: string, text: string) {
  await http(TG('sendMessage'), { method: 'POST', json: { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true } });
}

export async function telegramSetWebhook(url: string, secret: string) {
  const { data } = await http<{ ok: boolean; description?: string }>(TG('setWebhook'), { method: 'POST', json: { url, secret_token: secret, allowed_updates: ['message'] } });
  return data;
}

export async function telegramMe() {
  const { data } = await http<{ result: { username: string } }>(TG('getMe'));
  return data.result;
}
