import { prisma, writeAudit } from '@ams/db';
import { SETTING_DEFS, SETTING_KEYS, applySettings, encodeSetting, decodeSetting, maskSecret, testIntegration, keyStatus, telegramConfigured, telegramMe, telegramSetWebhook, appUrl } from '@ams/channels';
import { telegramSecret } from './telegram';
import type { SessionActor } from './session';

/** Load admin-entered integration keys into process.env (30s cache). */
export const loadIntegrations = (force = false) => applySettings(prisma, force);

export interface SettingView {
  key: string;
  source: 'settings' | 'env' | 'none';
  display: string;
  updatedAt: Date | null;
}

/** Current values for the settings page: secrets masked, never sent in full. */
export async function settingsView(): Promise<SettingView[]> {
  await loadIntegrations(true);
  const rows = await prisma.integrationSetting.findMany();
  return SETTING_DEFS.map((d) => {
    const row = rows.find((r) => r.key === d.key);
    let fromDb: string | null = null;
    if (row) {
      try {
        fromDb = decodeSetting(row.valueEnc);
      } catch {
        fromDb = null;
      }
    }
    const v = fromDb ?? process.env[d.key] ?? '';
    const source = fromDb != null ? 'settings' : v ? 'env' : 'none';
    return { key: d.key, source, display: v ? (d.secret ? maskSecret(v) : v) : '', updatedAt: row?.updatedAt ?? null };
  });
}

/**
 * Save form values. Empty secret = keep current. "clear_<KEY>" removes the DB value
 * (falls back to .env). Audit log records which keys changed, never the values.
 */
export async function saveSettings(actor: SessionActor, values: Record<string, string>, clear: string[]) {
  if (!actor.roles.includes('admin')) throw new Error('admin only');
  const changed: string[] = [];
  for (const d of SETTING_DEFS) {
    if (clear.includes(d.key)) {
      const del = await prisma.integrationSetting.deleteMany({ where: { key: d.key } });
      if (del.count) changed.push(`${d.key}:cleared`);
      continue;
    }
    if (!(d.key in values)) continue;
    let v = values[d.key]!.trim();
    if (d.secret && !v) continue;
    if (d.kind === 'bool') v = v === '1' ? '1' : '0';
    if (d.key === 'APP_URL' && v) {
      const u = new URL(v); // throws on garbage
      if (!/^https?:$/.test(u.protocol)) throw new Error('APP_URL must be http(s)');
      v = v.replace(/\/$/, '');
    }
    if (d.key === 'META_GRAPH_VERSION' && v && !/^v\d+\.\d+$/.test(v)) throw new Error('Graph version looks like v23.0');
    if (v.length > 2000) throw new Error(`${d.key} too long`);
    const existing = await prisma.integrationSetting.findUnique({ where: { key: d.key } });
    let same = false;
    if (existing) {
      try {
        same = decodeSetting(existing.valueEnc) === v;
      } catch {
        /* undecryptable: overwrite */
      }
    } else same = (process.env[d.key] ?? '') === v;
    if (same) continue;
    if (!v) {
      await prisma.integrationSetting.deleteMany({ where: { key: d.key } });
    } else {
      await prisma.integrationSetting.upsert({
        where: { key: d.key },
        create: { key: d.key, valueEnc: encodeSetting(v), updatedBy: actor.id },
        update: { valueEnc: encodeSetting(v), updatedBy: actor.id },
      });
    }
    changed.push(d.key);
  }
  if (changed.length) {
    await writeAudit(prisma, { orgId: actor.orgId, actorId: actor.id, entity: 'integration_settings', entityId: actor.orgId, action: 'update', after: { keys: changed }, ip: actor.ip });
  }
  await loadIntegrations(true);
  return changed;
}

export async function testGroup(group: 'meta' | 'google' | 'tiktok' | 'ai' | 'telegram') {
  if (group === 'telegram') return testTelegram();
  await loadIntegrations(true);
  return testIntegration(group);
}

export { SETTING_DEFS, SETTING_KEYS, keyStatus };

/** Telegram: verify the bot token and register our webhook with the secret header. */
export async function testTelegram(): Promise<{ ok: boolean; message: string }> {
  await loadIntegrations(true);
  if (!telegramConfigured()) return { ok: false, message: 'TELEGRAM_BOT_TOKEN not set' };
  try {
    const me = await telegramMe();
    await telegramSetWebhook(`${appUrl()}/api/v1/webhooks/telegram`, telegramSecret());
    return { ok: true, message: `@${me.username} webhook set` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
