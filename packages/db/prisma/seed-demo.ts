/* Demo bulk seed: 25 rows each of clients, brands(+kits), authors, books(+SKUs), briefs(+deliverables), jobs, tasks.
 * Idempotent (fixed UUIDs + upserts). Run after seed.ts: pnpm --filter @ams/db exec tsx prisma/seed-demo.ts */
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();
const N = 25;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const pick = <T,>(a: readonly T[], i: number) => a[i % a.length]!;
const day = (d: number) => new Date(Date.now() + d * 86_400_000);

const CO_BN = ['রূপসা', 'পদ্মা', 'মেঘনা', 'যমুনা', 'তিস্তা', 'কর্ণফুলী', 'সুরমা', 'বুড়িগঙ্গা', 'শীতলক্ষ্যা', 'ধলেশ্বরী', 'মধুমতী', 'কপোতাক্ষ', 'আত্রাই', 'গোমতী', 'ভৈরব', 'করতোয়া', 'ইছামতী', 'চিত্রা', 'নবগঙ্গা', 'সাঙ্গু', 'মাতামুহুরী', 'হালদা', 'ব্রহ্মপুত্র', 'কুশিয়ারা', 'মহানন্দা'];
const CO_EN = ['Rupsha', 'Padma', 'Meghna', 'Jamuna', 'Teesta', 'Karnaphuli', 'Surma', 'Buriganga', 'Shitalakshya', 'Dhaleshwari', 'Madhumati', 'Kopotakkho', 'Atrai', 'Gomti', 'Bhairab', 'Karatoya', 'Ichamati', 'Chitra', 'Nabaganga', 'Sangu', 'Matamuhuri', 'Halda', 'Brahmaputra', 'Kushiyara', 'Mahananda'];
const IND_BN = ['ফুডস', 'টেক', 'টেক্সটাইল', 'ফার্মা', 'ব্যাংক', 'মোটরস'];
const IND_EN = ['Foods', 'Tech', 'Textiles', 'Pharma', 'Bank', 'Motors'];
const FIRST = ['Ayesha', 'Rahim', 'Karim', 'Nadia', 'Sumon', 'Fahmida', 'Imran', 'Lima', 'Jahid', 'Rupa', 'Sabbir', 'Tania', 'Hasan'];
const FIRST_BN = ['আয়েশা', 'রহিম', 'করিম', 'নাদিয়া', 'সুমন', 'ফাহমিদা', 'ইমরান', 'লিমা', 'জাহিদ', 'রুপা', 'সাব্বির', 'তানিয়া', 'হাসান'];
const LAST = ['Hossain', 'Islam', 'Rahman', 'Akter', 'Chowdhury'];
const LAST_BN = ['হোসেন', 'ইসলাম', 'রহমান', 'আক্তার', 'চৌধুরী'];
const GENRES = ['fiction', 'nonfiction', 'children', 'poetry', 'history'];
const KINDS = [['reel', '9:16'], ['video', '16:9'], ['post', 'single'], ['post', 'carousel'], ['article', 'blog'], ['ad', 'creative']] as const;
const CHANNELS = ['facebook', 'youtube', 'instagram', 'tiktok', 'website'];
const BRIEF_STATUS = ['draft', 'submitted', 'clarifying', 'quoted', 'accepted'];
const JOB_STATES = ['brief.submitted', 'brief.quoted', 'assignment.planning', 'assignment.assigned', 'production.scripting', 'production.producing', 'review.qa', 'review.client_review', 'publish.scheduled', 'publish.published', 'publish.closed', 'on_hold'];
const TASK_STATUS = ['unassigned', 'assigned', 'accepted', 'in_progress', 'submitted', 'rework', 'verified', 'closed'];
const PRIORITY = ['low', 'normal', 'normal', 'high', 'urgent'];
const STAFF = [403, 404, 405, 406].map(id); // writer, editor, designer, qa from seed.ts

async function main() {
  for (let i = 0; i < N; i++) {
    const clientId = id(1000 + i), brandId = id(1100 + i), authorId = id(1300 + i), bookId = id(1400 + i), briefId = id(1600 + i), jobId = id(1700 + i);
    const c = { nameBn: `${CO_BN[i]} ${pick(IND_BN, i)}`, nameEn: `${CO_EN[i]} ${pick(IND_EN, i)}`, email: `contact${i + 1}@${CO_EN[i]!.toLowerCase()}.example`, phone: `+8801${String(700000000 + i * 1234567).slice(0, 9)}`, address: 'Dhaka, Bangladesh' };
    await db.client.upsert({ where: { id: clientId }, update: c, create: { id: clientId, orgId: ORG, ...c } });

    const b = { clientId, nameBn: `${CO_BN[i]} প্লাস`, nameEn: `${CO_EN[i]} Plus` };
    await db.brand.upsert({ where: { id: brandId }, update: b, create: { id: brandId, orgId: ORG, ...b } });
    const k = { brandId, colours: { primary: `hsl(${(i * 37) % 360} 60% 40%)`, accent: `hsl(${(i * 37 + 180) % 360} 70% 50%)` }, fonts: ['Hind Siliguri', 'Inter'], forbiddenWords: ['guaranteed'], tone: pick(['warm', 'bold', 'playful', 'formal', 'friendly'], i) };
    await db.brandKit.upsert({ where: { id: id(1200 + i) }, update: k, create: { id: id(1200 + i), orgId: ORG, logoKeys: [], ...k } });

    const a = { nameBn: `${pick(FIRST_BN, i)} ${pick(LAST_BN, i + 2)}`, nameEn: `${pick(FIRST, i)} ${pick(LAST, i + 2)}`, email: `author${i + 1}@example.com` };
    await db.author.upsert({ where: { id: authorId }, update: a, create: { id: authorId, orgId: ORG, ...a } });

    const book = { titleBn: `${CO_BN[i]} নদীর গল্প`, titleEn: `Tales of the ${CO_EN[i]}`, genre: pick(GENRES, i), pageCount: 80 + i * 12, status: pick(['published', 'in_production', 'draft'], i), language: 'bn' };
    await db.book.upsert({ where: { id: bookId }, update: book, create: { id: bookId, orgId: ORG, ...book } });
    await db.bookContributor.upsert({ where: { id: id(1450 + i) }, update: {}, create: { id: id(1450 + i), orgId: ORG, bookId, authorId, role: 'author' } });
    for (const s of [{ format: 'paperback', priceMrp: String(250 + i * 10) + '.00', stockQty: 50 + i * 7 }, { format: 'ebook', priceMrp: String(120 + i * 5) + '.00', stockQty: 0 }]) {
      await db.bookSku.upsert({ where: { bookId_format: { bookId, format: s.format } }, update: {}, create: { orgId: ORG, bookId, ...s, reorderLevel: s.format === 'paperback' ? 20 : 0 } });
    }

    const [kind, format] = pick(KINDS, i);
    const brief = { clientId, brandId, title: `${CO_EN[i]} ${kind} campaign`, jobType: kind, objective: 'Brand awareness', audience: 'Urban 18-35', languages: ['bn', 'en'], channels: [pick(CHANNELS, i), pick(CHANNELS, i + 2)], keyMessage: `${CO_EN[i]} Plus for every home`, tone: k.tone, budget: String(10000 + i * 2500) + '.00', deadline: day(7 + i), status: pick(BRIEF_STATUS, i) };
    await db.brief.upsert({ where: { id: briefId }, update: brief, create: { id: briefId, orgId: ORG, ...brief } });
    await db.briefDeliverable.upsert({ where: { id: id(1650 + i) }, update: {}, create: { id: id(1650 + i), orgId: ORG, briefId, kind, format, qty: 1 + (i % 3), durationS: kind === 'reel' ? 45 : kind === 'video' ? 180 : null } });

    const st = pick(JOB_STATES, i);
    const [stage, status] = st.includes('.') ? st.split('.') : [st, st];
    const job = { briefId, clientId, code: `DEMO-${String(i + 1).padStart(4, '0')}`, title: brief.title, stage: stage!, status: status!, priority: pick(PRIORITY, i), dueAt: day(10 + i) };
    await db.job.upsert({ where: { id: jobId }, update: job, create: { id: jobId, orgId: ORG, ...job } });

    const task = { jobId, title: `${kind === 'reel' || kind === 'video' ? 'Edit' : 'Write'} ${kind} for ${CO_EN[i]}`, stage: stage!, status: pick(TASK_STATUS, i), priority: job.priority, dueAt: day(5 + i), estHours: String(2 + (i % 6)) + '.00', preferredUserId: pick(STAFF, i), reportToId: id(402) };
    await db.task.upsert({ where: { id: id(1800 + i) }, update: task, create: { id: id(1800 + i), orgId: ORG, ...task } });
  }
  const counts = await Promise.all([db.client.count(), db.brand.count(), db.author.count(), db.book.count(), db.brief.count(), db.job.count(), db.task.count()]);
  console.log(`seed-demo ok: clients=${counts[0]} brands=${counts[1]} authors=${counts[2]} books=${counts[3]} briefs=${counts[4]} jobs=${counts[5]} tasks=${counts[6]}`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
