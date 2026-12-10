/**
 * Money helpers. Amounts are carried as integer minor units (paisa) in bigint.
 * Never use floats for money (CLAUDE.md rule 6).
 */
export type Minor = bigint;

/** Parse "1234.56" / 1234 / "1,234.5" into paisa. Rejects more than 2 decimals. */
export function toMinor(v: string | number | bigint): Minor {
  if (typeof v === 'bigint') return v * 100n;
  const s = String(v).replace(/,/g, '').trim();
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`Invalid money amount: ${v}`);
  const neg = m[1] ? -1n : 1n;
  const whole = BigInt(m[2]!);
  const frac = BigInt((m[3] ?? '').padEnd(2, '0'));
  return neg * (whole * 100n + frac);
}

export function fromMinor(m: Minor): string {
  const neg = m < 0n;
  const a = neg ? -m : m;
  const s = `${a / 100n}.${(a % 100n).toString().padStart(2, '0')}`;
  return neg ? `-${s}` : s;
}

/** Multiply by a decimal-string rate (e.g. VAT "15" percent, qty "1.5") with half-up rounding. */
export function mulDecimal(amount: Minor, factor: string): Minor {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(factor.trim());
  if (!m) throw new Error(`Invalid factor: ${factor}`);
  const dec = m[2] ?? '';
  const scale = 10n ** BigInt(dec.length);
  const f = BigInt(m[1]! + dec);
  return divRound(amount * f, scale);
}

export function percent(amount: Minor, pct: string): Minor {
  return divRound(mulDecimal(amount, pct), 100n);
}

export function divRound(n: bigint, d: bigint): bigint {
  const neg = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (ad * 2n);
  return neg ? -q : q;
}

export function formatBDT(m: Minor, locale: 'bn' | 'en' = 'en'): string {
  const [whole, frac] = fromMinor(m).split('.');
  // South Asian grouping: 12,34,567.89
  const w = whole!.replace('-', '');
  const last3 = w.slice(-3);
  const rest = w.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  let s = `${m < 0n ? '-' : ''}৳${rest ? rest + ',' : ''}${last3}.${frac}`;
  if (locale === 'bn') s = s.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]!);
  return s;
}
