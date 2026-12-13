import { describe, expect, it } from 'vitest';
import { encryptJson, decryptJson, signMediaKey, verifyMediaToken, signState, verifyState } from '../src/crypto';
import { chunkPlan } from '../src/tiktok';
import { testChannel } from '../src/test-channel';
import { PermanentError } from '../src/types';

describe('token encryption', () => {
  it('round-trips and is non-deterministic', () => {
    const t = { accessToken: 'EAAB...', pageId: '123' };
    const a = encryptJson(t), b = encryptJson(t);
    expect(a).not.toBe(b);
    expect(a).not.toContain('EAAB');
    expect(decryptJson(a)).toEqual(t);
  });
  it('detects tampering', () => {
    const a = encryptJson({ x: 1 });
    const parts = a.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');
    expect(() => decryptJson(parts.join(':'))).toThrow();
  });
});

describe('signed media URLs and OAuth state', () => {
  it('accepts valid, rejects expired or forged', () => {
    const now = Date.now();
    const tok = signMediaKey('org/2026-12/x.mp4', 60, now);
    expect(verifyMediaToken(tok, now)).toBe('org/2026-12/x.mp4');
    expect(verifyMediaToken(tok, now + 61_000)).toBeNull();
    expect(verifyMediaToken(tok.slice(0, -2) + 'AA', now)).toBeNull();
  });
  it('state binds data and expires in 15 min', () => {
    const now = Date.now();
    const s = signState({ org: 'o', user: 'u', p: 'meta' }, now);
    expect(verifyState(s, now)?.org).toBe('o');
    expect(verifyState(s, now + 16 * 60_000)).toBeNull();
    expect(verifyState('x.' + s.split('.')[1], now)).toBeNull();
  });
});

describe('tiktok chunk plan', () => {
  const MB = 1024 * 1024;
  it('single chunk up to 64 MB, else 10 MB chunks with a bigger last chunk', () => {
    expect(chunkPlan(30 * MB)).toEqual({ chunkSize: 30 * MB, count: 1 });
    expect(chunkPlan(105 * MB)).toEqual({ chunkSize: 10 * MB, count: 10 });
  });
});

describe('test channel', () => {
  const acc = { provider: 'test' as const, externalId: 't', tokens: { accessToken: 'x' } };
  it('publishes, fails permanently on #fail and transiently once on #flaky', async () => {
    expect((await testChannel.publish(acc, { text: 'ok', media: [], aiGenerated: false })).externalId).toMatch(/^test-/);
    await expect(testChannel.publish(acc, { text: 'x #fail', media: [], aiGenerated: false })).rejects.toBeInstanceOf(PermanentError);
    await expect(testChannel.publish(acc, { text: 'y #flaky', media: [], aiGenerated: false })).rejects.toThrow(/transient/);
    expect((await testChannel.publish(acc, { text: 'y #flaky', media: [], aiGenerated: false })).externalId).toMatch(/^test-/);
  });
});
