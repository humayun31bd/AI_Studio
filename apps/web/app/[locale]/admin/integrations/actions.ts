'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '../guard';
import { saveSettings, testGroup, SETTING_DEFS } from '@/lib/integrations';

export async function saveIntegrationsAction(locale: string, fd: FormData) {
  const actor = await requireAdmin(locale);
  const values: Record<string, string> = {};
  for (const d of SETTING_DEFS) {
    if (d.kind === 'bool') {
      if (fd.has(`present_${d.key}`)) values[d.key] = fd.get(d.key) === 'on' ? '1' : '0';
    } else if (fd.has(d.key)) values[d.key] = String(fd.get(d.key) ?? '');
  }
  const clear = fd.getAll('clear').map(String);
  let q = '';
  try {
    const changed = await saveSettings(actor, values, clear);
    q = `saved=${changed.length}`;
  } catch (e) {
    q = `error=${encodeURIComponent((e as Error).message.slice(0, 300))}`;
  }
  revalidatePath(`/${locale}/admin/integrations`);
  redirect(`/${locale}/admin/integrations?${q}`);
}

export async function testIntegrationAction(locale: string, group: 'meta' | 'google' | 'tiktok' | 'ai' | 'telegram') {
  await requireAdmin(locale);
  const r = await testGroup(group);
  redirect(`/${locale}/admin/integrations?test=${group}&ok=${r.ok ? 1 : 0}&msg=${encodeURIComponent(r.message.slice(0, 300))}#${group === 'telegram' ? 'messaging' : group}`);
}
