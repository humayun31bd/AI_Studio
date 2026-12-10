import { describe, expect, it } from 'vitest';
import { toMinor, fromMinor, percent, formatBDT, mulDecimal } from '../src/money';
import { quoteFromRateCard, passThrough, jobProfit, extraRevisionRounds } from '../src/pricing';
import { computeRoyalty } from '../src/royalty';
import { computeUserRating, rankCandidates, validateRating } from '../src/rating';
import { isValidIsbn13 } from '../src/isbn';
import { backSchedule, verificationEscalation } from '../src/schedule';

describe('money', () => {
  it('parses and formats without float error', () => {
    expect(toMinor('0.1') + toMinor('0.2')).toBe(toMinor('0.3'));
    expect(fromMinor(toMinor('1,234.5'))).toBe('1234.50');
    expect(() => toMinor('1.234')).toThrow();
  });
  it('rounds VAT half-up', () => {
    expect(percent(toMinor('10.03'), '15')).toBe(150n); // 1.5045 -> 1.50
    expect(percent(toMinor('10.10'), '15')).toBe(152n); // 1.515 -> 1.52
    expect(mulDecimal(toMinor('100'), '1.5')).toBe(15000n);
  });
  it('formats BDT with lakh grouping and Bangla digits', () => {
    expect(formatBDT(toMinor('1234567.89'))).toBe('৳12,34,567.89');
    expect(formatBDT(toMinor('500'), 'bn')).toBe('৳৫০০.০০');
  });
});

describe('pricing', () => {
  const card = [
    { kind: 'reel', format: '9:16', unitPrice: toMinor('5000'), vatPct: '15' },
    { kind: 'post', unitPrice: toMinor('1500'), vatPct: '15' },
  ];
  it('rate card x deliverables', () => {
    const q = quoteFromRateCard(
      [
        { kind: 'reel', format: '9:16', qty: 4 },
        { kind: 'post', format: 'carousel', qty: 8 },
      ],
      card,
    );
    expect(fromMinor(q.subtotal)).toBe('32000.00');
    expect(fromMinor(q.vat)).toBe('4800.00');
    expect(fromMinor(q.total)).toBe('36800.00');
  });
  it('throws on unknown deliverable', () => {
    expect(() => quoteFromRateCard([{ kind: 'podcast', qty: 1 }], card)).toThrow();
  });
  it('pass-through fee, profit, revisions', () => {
    expect(passThrough(toMinor('10000'), '12.5').total).toBe(toMinor('11250'));
    expect(jobProfit({ revenue: 1000n, labour: 300n, ai: 50n, spend: 100n })).toBe(550n);
    expect(extraRevisionRounds(3, 2)).toBe(1);
    expect(extraRevisionRounds(1, 2)).toBe(0);
  });
});

describe('royalty (hand-calculated case)', () => {
  it('mixed MRP / net receipts with advance recoupment', () => {
    // paperback: 10% of MRP 400 x 120 = 4,800.00 ; ebook: 25% of net 9,000.00 = 2,250.00 ; total 7,050.00
    const r = computeRoyalty(
      [
        { format: 'paperback', basis: 'mrp', pct: '10' },
        { format: 'ebook', basis: 'net_receipts', pct: '25' },
      ],
      [
        { format: 'paperback', units: 120, mrp: toMinor('400'), netReceipts: toMinor('33600') },
        { format: 'ebook', units: 60, mrp: toMinor('200'), netReceipts: toMinor('9000') },
      ],
      toMinor('5000'),
    );
    expect(fromMinor(r.royalty)).toBe('7050.00');
    expect(fromMinor(r.recouped)).toBe('5000.00');
    expect(fromMinor(r.payable)).toBe('2050.00');
    expect(r.advanceRemaining).toBe(0n);
    expect(r.units).toBe(180);
  });
});

describe('rating and recommendation', () => {
  const now = new Date('2026-12-10');
  it('70/30 weighted 90-day rating', () => {
    const r = computeUserRating(
      [
        { raterType: 'report_to', quality: 4, timeliness: 4, communication: 4, createdAt: new Date('2026-12-01') },
        { raterType: 'client', quality: 5, timeliness: 5, communication: 5, createdAt: new Date('2026-12-02') },
        { raterType: 'report_to', quality: 1, timeliness: 1, communication: 1, createdAt: new Date('2026-01-01') },
      ],
      now,
    );
    expect(r).toBe(4.3);
  });
  it('validates 1-5', () => {
    expect(() => validateRating({ quality: 6, timeliness: 3, communication: 3 })).toThrow();
  });
  it('higher rating ranks higher when otherwise equal', () => {
    const base = { skillTags: ['video'], languages: ['bn'], openHoursThisWeek: 10, weeklyCapacity: 40, availableBeforeDue: true };
    const ranked = rankCandidates(
      [
        { ...base, userId: 'a', rating: 3 },
        { ...base, userId: 'b', rating: 4.5 },
      ],
      { skills: ['video'], languages: ['bn'] },
    );
    expect(ranked[0]!.userId).toBe('b');
  });
});

describe('isbn, scheduling', () => {
  it('ISBN-13 checksum', () => {
    expect(isValidIsbn13('978-3-16-148410-0')).toBe(true);
    expect(isValidIsbn13('978-3-16-148410-1')).toBe(false);
  });
  it('back-schedules and compresses', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const ms = backSchedule(new Date('2026-12-20T00:00:00Z'), now);
    expect(ms.find((m) => m.kind === 'script_due')!.dueAt.toISOString()).toBe('2026-12-13T00:00:00.000Z');
    const tight = backSchedule(new Date('2026-12-04T00:00:00Z'), now);
    expect(tight[0]!.compressed).toBe(true);
    expect(tight[0]!.dueAt >= now).toBe(true);
  });
  it('verification escalation by working hours', () => {
    const sub = new Date(2026, 11, 6, 9, 0); // Sunday 09:00 local
    expect(verificationEscalation(sub, new Date(2026, 11, 6, 17, 0))).toBe('none');
    expect(verificationEscalation(sub, new Date(2026, 11, 9, 9, 0))).toBe('remind'); // 27h
    expect(verificationEscalation(sub, new Date(2026, 11, 14, 9, 0))).toBe('escalate');
  });
});
