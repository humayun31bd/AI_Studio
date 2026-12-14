// quick smoke: login as admin, fetch pages, expect 200 + marker text
const base = 'http://localhost:3000';
let cookie = '';
async function req(path, init = {}) {
  const r = await fetch(base + path, { ...init, redirect: 'manual', headers: { ...(init.headers || {}), cookie } });
  const sc = r.headers.getSetCookie?.() ?? [];
  for (const c of sc) { const kv = c.split(';')[0]; const k = kv.split('=')[0]; cookie = cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(kv).join('; '); }
  return r;
}
const csrf = await (await req('/api/auth/csrf')).json();
await req('/api/auth/callback/credentials', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrfToken: csrf.csrfToken, email: 'admin@studio.test', password: 'password123', json: 'true' }) });
const pages = [
  ['/en/business/employees', 'Actions'], ['/en/business/employees?tab=payroll', 'Payroll history'], ['/bn/business/employees', 'অ্যাকশন'],
  ['/en/business/expenses', 'Actions'], ['/en/business/services', 'Actions'], ['/en/admin/clients', 'Actions'], ['/en/admin/users', 'Actions'], ['/en/business/orders', 'Orders'],
];
let bad = 0;
for (const [p, m] of pages) {
  const r = await req(p); const t = await r.text();
  const ok = r.status === 200 && t.includes(m);
  if (!ok) bad++;
  console.log(ok ? 'OK ' : 'BAD', r.status, p, ok ? '' : t.slice(0, 200).replace(/\s+/g, ' '));
}
process.exit(bad ? 1 : 0);
