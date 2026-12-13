import { describe, expect, it } from 'vitest';
import { applySettings, encodeSetting, decodeSetting, maskSecret, keyStatus, SETTING_DEFS } from '../src/settings';
import { oauthConfigured } from '../src/index';

const store = (rows: { key: string; v: string }[]) => ({
  integrationSetting: { findMany: async () => rows.map((r) => ({ key: r.key, valueEnc: encodeSetting(r.v), updatedAt: new Date(), updatedBy: null })) },
});

describe('integration settings', () => {
  it('encrypts values (never stored in clear)', () => {
    const enc = encodeSetting('super-secret-123');
    expect(enc).not.toContain('super-secret');
    expect(decodeSetting(enc)).toBe('super-secret-123');
  });

  it('DB values override .env and removal falls back to .env', async () => {
    process.env.META_APP_ID = 'from-env';
    delete process.env.META_APP_SECRET;
    await applySettings(store([{ key: 'META_APP_ID', v: 'from-db' }, { key: 'META_APP_SECRET', v: 's3cret' }]), true);
    expect(process.env.META_APP_ID).toBe('from-db');
    expect(oauthConfigured().meta).toBe(true);
    await applySettings(store([]), true);
    expect(process.env.META_APP_ID).toBe('from-env');
    expect(process.env.META_APP_SECRET).toBeUndefined();
    expect(oauthConfigured().meta).toBe(false);
  });

  it('ignores unknown keys (cannot overwrite DATABASE_URL etc.)', async () => {
    process.env.DATABASE_URL = 'keep';
    await applySettings(store([{ key: 'DATABASE_URL', v: 'evil' }]), true);
    expect(process.env.DATABASE_URL).toBe('keep');
  });

  it('masks secrets and checks the encryption key', () => {
    expect(maskSecret('abcdefgh1234')).toBe('••••••1234');
    expect(maskSecret('ab')).toBe('••••');
    const old = process.env.TOKEN_ENC_KEY;
    process.env.TOKEN_ENC_KEY = Buffer.alloc(32, 1).toString('base64');
    expect(keyStatus()).toBe('ok');
    process.env.TOKEN_ENC_KEY = 'short';
    expect(keyStatus()).toBe('invalid');
    delete process.env.TOKEN_ENC_KEY;
    expect(keyStatus()).toBe('missing');
    if (old) process.env.TOKEN_ENC_KEY = old;
  });

  it('every secret field is marked secret', () => {
    for (const d of SETTING_DEFS) if (/SECRET/.test(d.key)) expect(d.secret).toBe(true);
  });
});
