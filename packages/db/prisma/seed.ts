/* Idempotent seed: running it twice yields the same data (fixed UUIDs + upserts). */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { SEED_ROLES, PERMISSION_MATRIX, type Role } from '@ams/domain';

const db = new PrismaClient();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);

async function main() {
  await db.org.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, name: 'ARGG AI Media Studio' } });

  // Roles + permissions from the domain matrix
  const roleIds: Record<string, string> = {};
  for (const [i, r] of SEED_ROLES.entries()) {
    const role = await db.role.upsert({
      where: { orgId_key: { orgId: ORG, key: r.key } },
      update: { nameBn: r.name_bn, nameEn: r.name_en, rbac: r.rbac },
      create: { id: id(100 + i), orgId: ORG, key: r.key, rbac: r.rbac, nameBn: r.name_bn, nameEn: r.name_en },
    });
    roleIds[r.key] = role.id;
    for (const [action, row] of Object.entries(PERMISSION_MATRIX)) {
      const scope = row[r.rbac as Role];
      if (!scope) continue;
      await db.permission.upsert({
        where: { roleId_action: { roleId: role.id, action } },
        update: { scope },
        create: { orgId: ORG, roleId: role.id, action, scope },
      });
    }
  }

  // Clients, brands, kits
  const clients = [
    { id: id(200), nameBn: 'সবুজ বাংলা ফুডস', nameEn: 'Sobuj Bangla Foods', email: 'marketing@sobujfoods.example' },
    { id: id(201), nameBn: 'আলো টেক লিমিটেড', nameEn: 'Alo Tech Ltd', email: 'hello@alotech.example' },
  ];
  for (const c of clients) await db.client.upsert({ where: { id: c.id }, update: c, create: { ...c, orgId: ORG } });
  const brands = [
    { id: id(210), clientId: id(200), nameBn: 'সবুজ চা', nameEn: 'Sobuj Tea' },
    { id: id(211), clientId: id(201), nameBn: 'আলো পে', nameEn: 'Alo Pay' },
  ];
  for (const b of brands) await db.brand.upsert({ where: { id: b.id }, update: b, create: { ...b, orgId: ORG } });
  const kits = [
    { id: id(220), brandId: id(210), colours: { primary: '#2E7D32', accent: '#FBC02D' }, fonts: ['Hind Siliguri'], forbiddenWords: ['সেরা', 'guaranteed'], tone: 'warm, homely' },
    { id: id(221), brandId: id(211), colours: { primary: '#1565C0', accent: '#00ACC1' }, fonts: ['Noto Sans Bengali', 'Inter'], forbiddenWords: ['risk-free', 'ঝুঁকিমুক্ত'], tone: 'confident, simple' },
  ];
  for (const k of kits) await db.brandKit.upsert({ where: { id: k.id }, update: k, create: { ...k, orgId: ORG, logoKeys: [] } });

  // Authors
  const authors = [
    { id: id(300), nameBn: 'রাশেদা খাতুন', nameEn: 'Rasheda Khatun', email: 'rasheda@example.com' },
    { id: id(301), nameBn: 'তানভীর আহমেদ', nameEn: 'Tanvir Ahmed', email: 'tanvir@example.com' },
  ];
  for (const a of authors) await db.author.upsert({ where: { id: a.id }, update: a, create: { ...a, orgId: ORG } });

  // 12 users across roles (password for all: password123)
  const hash = await bcrypt.hash('password123', 10);
  const users: { n: number; name: string; email: string; role: string; skills?: string[]; reportTo?: number; clientId?: string; authorId?: string }[] = [
    { n: 400, name: 'Admin', email: 'admin@studio.test', role: 'admin' },
    { n: 401, name: 'Nusrat (AM)', email: 'am@studio.test', role: 'account_manager', reportTo: 400 },
    { n: 402, name: 'Farhan (Producer)', email: 'producer@studio.test', role: 'producer', reportTo: 400 },
    { n: 403, name: 'Sadia (Writer)', email: 'writer@studio.test', role: 'writer', skills: ['script', 'copy', 'reel'], reportTo: 402 },
    { n: 404, name: 'Arif (Editor)', email: 'editor@studio.test', role: 'editor', skills: ['video', 'reel', 'subtitle'], reportTo: 402 },
    { n: 405, name: 'Mitu (Designer)', email: 'designer@studio.test', role: 'editor', skills: ['design', 'post', 'carousel'], reportTo: 402 },
    { n: 406, name: 'Rafi (QA)', email: 'qa@studio.test', role: 'reviewer', reportTo: 402 },
    { n: 407, name: 'Shirin (Approver)', email: 'approver@studio.test', role: 'approver', reportTo: 400 },
    { n: 408, name: 'Tamim (Social)', email: 'social@studio.test', role: 'publisher', reportTo: 401 },
    { n: 409, name: 'Kamal (Finance)', email: 'finance@studio.test', role: 'finance', reportTo: 400 },
    { n: 410, name: 'Sobuj Client', email: 'client@sobujfoods.test', role: 'client', clientId: id(200) },
    { n: 411, name: 'Rasheda Khatun', email: 'author@argg.test', role: 'author', authorId: id(300) },
  ];
  for (const u of users) {
    const data = {
      name: u.name,
      email: u.email,
      passwordHash: hash,
      skillTags: u.skills ?? [],
      languages: ['bn', 'en'],
      clientId: u.clientId ?? null,
      authorId: u.authorId ?? null,
      hourlyCost: u.skills ? '600.00' : null,
    };
    await db.user.upsert({ where: { id: id(u.n) }, update: data, create: { id: id(u.n), orgId: ORG, ...data } });
  }
  for (const u of users) {
    if (u.reportTo) await db.user.update({ where: { id: id(u.n) }, data: { reportToId: id(u.reportTo) } });
    await db.userRole.upsert({
      where: { userId_roleId: { userId: id(u.n), roleId: roleIds[u.role]! } },
      update: {},
      create: { orgId: ORG, userId: id(u.n), roleId: roleIds[u.role]! },
    });
  }

  // Rate card (BDT, VAT 15% default; see open-questions)
  const rates = [
    { kind: 'reel', format: '9:16', nameBn: 'রিল (৯:১৬, ৩০-৬০ সে.)', nameEn: 'Reel 9:16, 30-60s', unitPrice: '6000.00' },
    { kind: 'video', format: '16:9', nameBn: 'লং-ফর্ম ভিডিও', nameEn: 'Long-form video', unitPrice: '25000.00' },
    { kind: 'post', format: 'single', nameBn: 'সোশ্যাল পোস্ট', nameEn: 'Social post', unitPrice: '1500.00' },
    { kind: 'post', format: 'carousel', nameBn: 'ক্যারোসেল', nameEn: 'Carousel', unitPrice: '2500.00' },
    { kind: 'article', format: 'blog', nameBn: 'আর্টিকেল / ব্লগ', nameEn: 'Article / blog', unitPrice: '4000.00' },
    { kind: 'podcast', format: 'audio', nameBn: 'পডকাস্ট', nameEn: 'Podcast episode', unitPrice: '12000.00' },
    { kind: 'ad', format: 'creative', nameBn: 'অ্যাড ক্রিয়েটিভ', nameEn: 'Ad creative', unitPrice: '5000.00' },
    { kind: 'trailer', format: '16:9', nameBn: 'বুক ট্রেলার', nameEn: 'Book trailer', unitPrice: '15000.00' },
  ];
  for (const [i, r] of rates.entries()) {
    await db.rateCard.upsert({
      where: { orgId_kind_format: { orgId: ORG, kind: r.kind, format: r.format } },
      update: r,
      create: { id: id(500 + i), orgId: ORG, ...r },
    });
  }

  // Books + SKUs
  const books = [
    { n: 600, titleBn: 'নদীর নাম মধুমতী', titleEn: 'A River Named Madhumati', genre: 'fiction', pageCount: 240, authorId: id(300), status: 'published' },
    { n: 601, titleBn: 'শিশুদের বিজ্ঞান', titleEn: 'Science for Children', genre: 'children', pageCount: 96, authorId: id(301), status: 'published' },
    { n: 602, titleBn: 'ডিজিটাল বাংলাদেশের গল্প', titleEn: 'Stories of Digital Bangladesh', genre: 'nonfiction', pageCount: 320, authorId: id(300), status: 'in_production' },
  ];
  for (const b of books) {
    const { n, authorId, ...data } = b;
    await db.book.upsert({ where: { id: id(n) }, update: data, create: { id: id(n), orgId: ORG, language: 'bn', ...data } });
    await db.bookContributor.upsert({ where: { id: id(n + 50) }, update: {}, create: { id: id(n + 50), orgId: ORG, bookId: id(n), authorId, role: 'author' } });
    const skus = [
      { format: 'paperback', priceMrp: '400.00', stockQty: 200 },
      { format: 'ebook', priceMrp: '200.00', stockQty: 0 },
    ];
    for (const s of skus) {
      await db.bookSku.upsert({
        where: { bookId_format: { bookId: id(n), format: s.format } },
        update: {},
        create: { orgId: ORG, bookId: id(n), ...s, reorderLevel: s.format === 'paperback' ? 30 : 0 },
      });
    }
  }

  // Contract (royalty rules are placeholders pending open question)
  await db.contract.upsert({
    where: { id: id(700) },
    update: {},
    create: {
      id: id(700),
      orgId: ORG,
      bookId: id(600),
      authorId: id(300),
      model: 'royalty',
      royaltyRules: [
        { format: 'paperback', basis: 'mrp', pct: '10' },
        { format: 'ebook', basis: 'net_receipts', pct: '25' },
      ],
      advance: '5000.00',
      advanceRemaining: '5000.00',
      term: '5 years',
      signedAt: new Date('2026-06-01'),
    },
  });

  const counts = await Promise.all([db.user.count(), db.role.count(), db.book.count(), db.bookSku.count(), db.rateCard.count()]);
  console.log(`seed ok: users=${counts[0]} roles=${counts[1]} books=${counts[2]} skus=${counts[3]} rates=${counts[4]}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
