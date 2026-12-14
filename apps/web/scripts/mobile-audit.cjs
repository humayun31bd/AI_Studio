// Mobile audit: logs in per role, visits pages at 375px, reports horizontal overflow + culprits, saves screenshots.
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = process.env.OUT || path.join(process.env.TEMP, 'mob');
fs.mkdirSync(OUT, { recursive: true });
const W = Number(process.env.W || 375);

const ROLES = {
  admin: ['admin@studio.test', [
    '/bn/studio', '/bn/studio/jobs', '/bn/studio/tasks', '/bn/studio/briefs/new', '/bn/studio/inbox', '/bn/studio/inbox/settings', '/bn/studio/reports', '/bn/studio/social', '/bn/studio/social/new', '/bn/studio/social/accounts', '/bn/studio/social/analytics', '/bn/studio/telegram', '/bn/studio/voice', '/bn/studio/links', '/bn/studio/performance', '/bn/studio/expenses', '/bn/studio/payslip', '/bn/studio/leave', '/bn/studio/me',
    '/bn/admin', '/bn/admin/users', '/bn/admin/clients', '/bn/admin/rates', '/bn/admin/prompts', '/bn/admin/integrations', '/bn/admin/audit', '/bn/admin/server',
    '/bn/business', '/bn/business/employees', '/bn/business/employees?tab=payroll', '/bn/business/expenses', '/bn/business/services', '/bn/business/orders',
    '/bn/settings', '/bn/me', '/bn/notifications',
  ], [/\/bn\/studio\/jobs\/[0-9a-f-]{36}$/, /\/bn\/business\/employees\/[0-9a-f-]{36}$/, /\/bn\/business\/orders\/[0-9a-f-]{36}$/, /\/bn\/studio\/reports\/[0-9a-f-]{36}$/, /\/bn\/studio\/social\/[0-9a-f-]{36}$/]],
  client: ['client@sobujfoods.test', ['/bn/portal', '/bn/portal/reports', '/bn/portal/social'], [/\/bn\/portal\/jobs\/[0-9a-f-]{36}$/]],
};
const PUBLIC = ['/bn/login', '/en/login', '/bn/privacy', '/bn/terms'];

const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
async function audit(page, url, tag) {
  if (ONLY && !ONLY.includes(url)) return [];
  const res = await page.goto(BASE + url, { waitUntil: 'load', timeout: 60000 }).catch((e) => ({ status: () => 'ERR ' + e.message.slice(0, 60) }));
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const sw = document.documentElement.scrollWidth;
    const scrollable = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowX) && p !== document.body && p !== document.documentElement) return true; } return false; };
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const b = el.getBoundingClientRect();
      if (!b.width || getComputedStyle(el).position === 'fixed') continue;
      if (b.right > vw + 1 && !scrollable(el)) {
        const id = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 4).join('.') : '');
        bad.push(`${id} r=${Math.round(b.right)} w=${Math.round(b.width)} "${(el.textContent || '').trim().slice(0, 30)}"`);
      }
    }
    // tiny tap targets
    const small = [...document.querySelectorAll('a,button,input,select')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height && b.height < 24 && getComputedStyle(e).display !== 'none'; }).length;
    return { vw, sw, bad: bad.slice(0, 6), nBad: bad.length, small, links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')) };
  });
  const name = (tag + url).replace(/[^a-z0-9]+/gi, '_').slice(0, 90);
  await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: false });
  const over = r.sw > r.vw;
  console.log(`${over ? 'OVERFLOW' : 'ok      '} ${typeof res?.status === 'function' ? res.status() : ''} ${tag} ${url} sw=${r.sw}/${r.vw} smallTaps=${r.small}`);
  if (over || r.nBad) for (const b of r.bad) console.log('    - ' + b);
  return r.links;
}

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  for (const [role, [email, pages, dyn]] of Object.entries(ROLES)) {
    const ctx = await browser.newContext({ viewport: { width: W, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/bn/login', { waitUntil: 'networkidle' });
    await page.fill('input[name=email]', email);
    await page.fill('input[name=password]', 'password123');
    await Promise.all([page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 }).catch(() => {}), page.click('button[type=submit], form button')]);
    const found = new Set();
    for (const u of pages) {
      const links = await audit(page, u, role);
      for (const l of links) for (const re of dyn) if (re.test(l) && ![...found].some((f) => re.test(f))) found.add(l);
    }
    for (const u of found) await audit(page, u, role);
    // open sidebar / menu screenshot on dashboard
    await ctx.close();
  }
  const ctx = await browser.newContext({ viewport: { width: W, height: 812 }, isMobile: true });
  const page = await ctx.newPage();
  for (const u of PUBLIC) await audit(page, u, 'public');
  await browser.close();
})();
