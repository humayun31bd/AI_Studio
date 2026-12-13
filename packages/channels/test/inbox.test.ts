import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseMetaWebhook, parseWhatsAppStatuses, sendReply, verifyMetaSignature } from '../src/inbox';

describe('inbox webhooks', () => {
  it('verifies X-Hub-Signature-256', () => {
    const body = '{"a":1}';
    const sig = 'sha256=' + createHmac('sha256', 's3cret').update(body).digest('hex');
    expect(verifyMetaSignature(body, sig, 's3cret')).toBe(true);
    expect(verifyMetaSignature(body + ' ', sig, 's3cret')).toBe(false);
    expect(verifyMetaSignature(body, sig, undefined)).toBe(false);
    expect(verifyMetaSignature(body, 'sha256=00', 's3cret')).toBe(false);
  });

  it('parses page comments (reply threads under the root) and Messenger DMs', () => {
    const ev = parseMetaWebhook({
      object: 'page',
      entry: [
        { id: 'P1', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C2', parent_id: 'C1', post_id: 'P1_9', message: 'দাম কত?', from: { id: 'U1', name: 'Rahim' }, created_time: 1765000000 } }] },
        { id: 'P1', messaging: [{ sender: { id: 'U2' }, recipient: { id: 'P1' }, timestamp: 1765000000000, message: { mid: 'm1', text: 'hello' } }, { sender: { id: 'P1' }, recipient: { id: 'U2' }, timestamp: 1765000001000, message: { mid: 'm2', text: 'hi!', is_echo: true } }] },
      ],
    });
    expect(ev[0]).toMatchObject({ provider: 'facebook', kind: 'comment', threadKey: 'c:C1', replyTo: 'C1', messageId: 'C2', text: 'দাম কত?', from: { name: 'Rahim' } });
    expect(ev[1]).toMatchObject({ provider: 'facebook', kind: 'dm', threadKey: 'dm:U2', replyTo: 'U2', echo: false });
    expect(ev[2]).toMatchObject({ threadKey: 'dm:U2', echo: true });
  });

  it('parses Instagram comments and WhatsApp messages + statuses', () => {
    const ig = parseMetaWebhook({ object: 'instagram', entry: [{ id: 'IG1', changes: [{ field: 'comments', value: { id: 'IC1', text: 'nice', from: { id: 'X', username: 'karim' }, media: { id: 'M1' } } }] }] });
    expect(ig[0]).toMatchObject({ provider: 'instagram', kind: 'comment', threadKey: 'c:IC1', postId: 'M1', from: { handle: 'karim' } });
    const wa = { object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'PH1' }, contacts: [{ wa_id: '8801711', profile: { name: 'Sumi' } }], messages: [{ id: 'wamid.1', from: '8801711', timestamp: '1765000000', type: 'text', text: { body: 'অর্ডার করতে চাই' } }], statuses: [{ id: 'wamid.out', status: 'failed', errors: [{ title: 'Re-engagement message' }] }] } }] }] };
    expect(parseMetaWebhook(wa)[0]).toMatchObject({ provider: 'whatsapp', accountExternalId: 'PH1', threadKey: 'wa:8801711', replyTo: '8801711', from: { name: 'Sumi', handle: '+8801711' }, text: 'অর্ডার করতে চাই' });
    expect(parseWhatsAppStatuses(wa)).toEqual([{ messageId: 'wamid.out', status: 'failed', error: 'Re-engagement message' }]);
    expect(parseMetaWebhook({ object: 'page', entry: [{ id: 'P', changes: [{ field: 'feed', value: { item: 'like', verb: 'add' } }] }] })).toEqual([]);
  });

  it('test channel sends without network', async () => {
    expect(await sendReply('test', { accessToken: 'x' }, 'T', { kind: 'dm', replyTo: 'u' }, 'ok')).toMatch(/^test-out-/);
    await expect(sendReply('test', { accessToken: 'x' }, 'T', { kind: 'dm', replyTo: 'u' }, 'x #fail')).rejects.toThrow(/forced/);
  });
});
