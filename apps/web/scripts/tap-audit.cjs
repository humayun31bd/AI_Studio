// Lists tap targets under 24px tall at 375px (WCAG 2.5.8) for a few pages.
const { chromium } = require('playwright-core');
const BASE = process.env.BASE || 'http://localhost:3000';
const PAGES = (process.env.PAGES || '/bn/admin/integrations,/bn/studio/jobs,/bn/business/orders,/bn/notifications,/bn/business/employees/00000000-0000-4000-8000-000000000400,/bn/studio/expenses').split(',');
(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  const c = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const p = await c.newPage();
  await p.goto(BASE + '/bn/login');
  await p.fill('input[name=email]', process.env.EMAIL || 'admin@studio.test');
  await p.fill('input[name=password]', 'password123');
  await Promise.all([p.waitForURL((u) => !u.pathname.includes('/login')), p.click('form button')]);
  for (const u of PAGES) {
    await p.goto(BASE + u);
    const r = await p.evaluate(() => [...document.querySelectorAll('a,button,input,select')]
      .filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height && b.height < 24; })
      .map((e) => `${e.tagName}${e.type ? ':' + e.type : ''} .${String(e.className).slice(0, 50)} h=${Math.round(e.getBoundingClientRect().height)} "${e.textContent.trim().slice(0, 15)}"`));
    console.log(u); for (const x of r) console.log('   ' + x);
  }
  await b.close();
})();
