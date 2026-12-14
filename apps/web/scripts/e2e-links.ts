/**
 * Brief attachments + short links / QR against the real DB and upload dir.
 * Run: pnpm --filter @ams/web e2e:links
 */
import QRCode from 'qrcode';
import { prisma } from '@ams/db';
import * as svc from '../lib/services';
import * as links from '../lib/links';
import { openUpload } from '../lib/storage';

const ORG = '00000000-0000-4000-8000-000000000001';
const CLIENT_USER = { id: '00000000-0000-4000-8000-000000000410', orgId: ORG, roles: ['client' as const], clientId: '00000000-0000-4000-8000-000000000200', ip: '10.0.0.5' };
const AM = { id: '00000000-0000-4000-8000-000000000401', orgId: ORG, roles: ['account_manager' as const], ip: '10.0.0.6' };

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}
async function rejects(p: Promise<unknown>, msg: string) {
  try {
    await p;
  } catch {
    return assert(true, msg);
  }
  assert(false, msg);
}

async function main() {
  console.log('brief attachments');
  const { brief } = await svc.createBrief(CLIENT_USER, {
    clientId: CLIENT_USER.clientId, title: 'e2e attach', jobType: 'reel', languages: ['bn'], deliverables: [{ kind: 'reel', qty: 1 }],
  });
  const f1 = new File([Buffer.from('logo-bytes')], 'লোগো.png', { type: 'image/png' });
  const f2 = new File([Buffer.from('%PDF-1.4 guide')], 'brand guide.pdf', { type: 'application/pdf' });
  await svc.addBriefAttachments(CLIENT_USER, brief.id, [f1, f2]);
  let b = await prisma.brief.findUniqueOrThrow({ where: { id: brief.id } });
  let files = svc.briefFiles(b.references);
  assert(files.length === 2, 'client attached 2 files');
  assert(files[0]!.name === 'লোগো.png' && files[0]!.sha256.length === 64, 'Bangla name kept, sha256 stored');
  const disk = await openUpload(files[1]!.key);
  assert(disk.size === f2.size, 'file is on disk with right size');
  disk.stream.destroy();
  await rejects(svc.addBriefAttachments(CLIENT_USER, brief.id, []), 'empty upload rejected');
  const OTHER = { ...CLIENT_USER, clientId: '00000000-0000-4000-8000-0000000002ff' };
  await rejects(svc.addBriefAttachments(OTHER, brief.id, [f1]), 'other client cannot attach');
  await svc.removeBriefAttachment(AM, brief.id, files[0]!.key);
  b = await prisma.brief.findUniqueOrThrow({ where: { id: brief.id } });
  files = svc.briefFiles(b.references);
  assert(files.length === 1 && String(files[0]!.name) === 'brand guide.pdf', 'AM removed one attachment');
  const audit = await prisma.auditLog.count({ where: { entityId: brief.id, action: { in: ['attach', 'detach'] } } });
  assert(audit === 2, 'attach + detach audited');

  console.log('short links + QR');
  const l = await links.createShortLink(AM, { targetUrl: 'https://example.com/eid', campaign: 'Eid', utmSource: 'print', utmMedium: 'qr' });
  assert(/^[A-Za-z0-9]{3,8}$/.test(l.code), `random code ${l.code}`);
  assert((l.utm as Record<string, string>).utm_medium === 'qr', 'utm stored');
  await rejects(links.createShortLink(AM, { targetUrl: 'https://example.com', code: l.code }), 'duplicate code rejected');
  await rejects(links.createShortLink(AM, { targetUrl: 'javascript:alert(1)' }), 'non-http url rejected');
  await rejects(links.createShortLink(CLIENT_USER, { targetUrl: 'https://example.com' }), 'client cannot create links');
  await prisma.linkEvent.createMany({ data: [{ orgId: ORG, linkId: l.id, kind: 'scan' }, { orgId: ORG, linkId: l.id, kind: 'scan' }, { orgId: ORG, linkId: l.id, kind: 'click' }] });
  const row = (await links.listShortLinks(ORG)).find((x) => x.id === l.id);
  assert(row && row.scans === 2 && row.clicks === 1 && row.last30 === 3 && row.label === 'Eid', 'counts + label listed');
  const png = await QRCode.toBuffer(`http://localhost/q/${l.code}?s=qr`, { type: 'png', width: 512 });
  assert(png.subarray(1, 4).toString() === 'PNG', 'QR PNG renders');
  const svg = await QRCode.toString(`http://localhost/q/${l.code}?s=qr`, { type: 'svg' });
  assert(svg.includes('<svg'), 'QR SVG renders');
  await links.deleteShortLink(AM, l.id);
  assert(!(await prisma.shortLink.findUnique({ where: { id: l.id } })), 'link deleted with events');
  console.log('\nE2E LINKS PASS');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
