import { createHash, randomUUID } from 'node:crypto';
import { PermanentError, type ChannelProvider } from './types';

/**
 * "Test channel": publishes nowhere. Lets the whole pipeline (approval, schedule, queue,
 * retries, metrics) run locally before Meta/Google/TikTok apps are approved.
 * Text containing "#fail" fails permanently, "#flaky" fails on the first attempt.
 */
const flaky = new Set<string>();

export const testChannel: ChannelProvider = {
  network: 'test',
  async publish(_acc, p) {
    if (p.text.includes('#fail')) throw new PermanentError('test channel: forced failure (#fail)');
    const key = createHash('sha1').update(p.text).digest('hex');
    if (p.text.includes('#flaky') && !flaky.has(key)) {
      flaky.add(key);
      throw new Error('test channel: transient failure (#flaky)');
    }
    const id = `test-${randomUUID()}`;
    return { externalId: id, url: undefined, notes: [`test channel: ${p.media.length} media, ${p.text.length} chars`] };
  },
  async metrics(_acc, id) {
    // Deterministic, growing numbers so charts have something to show.
    const seed = parseInt(createHash('md5').update(id).digest('hex').slice(0, 6), 16);
    const days = 1 + (Math.floor(Date.now() / 86_400_000) % 7);
    const views = (seed % 900) * days + 100;
    return { views, reach: Math.round(views * 0.8), likes: Math.round(views * 0.06), comments: Math.round(views * 0.01), shares: Math.round(views * 0.005), saves: Math.round(views * 0.004) };
  },
};
