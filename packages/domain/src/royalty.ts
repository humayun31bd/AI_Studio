import { type Minor, percent } from './money';

/**
 * Royalty engine (spec Sales). Basis per format: % of net receipts or % of MRP.
 * Actual ARGG rules are an open question; the engine supports both.
 */
export interface RoyaltyRule {
  format: string; // hardcover, paperback, ebook, audiobook, or '*'
  basis: 'net_receipts' | 'mrp';
  pct: string;
}

export interface SaleLine {
  format: string;
  units: number;
  mrp: Minor; // per unit
  netReceipts: Minor; // total for line, after discounts/returns
}

export interface RoyaltyStatementCalc {
  units: number;
  netReceipts: Minor;
  royalty: Minor;
  recouped: Minor;
  payable: Minor;
  advanceRemaining: Minor;
}

export function computeRoyalty(rules: RoyaltyRule[], sales: SaleLine[], advanceRemaining: Minor): RoyaltyStatementCalc {
  let units = 0;
  let net = 0n;
  let royalty = 0n;
  for (const s of sales) {
    const rule = rules.find((r) => r.format === s.format) ?? rules.find((r) => r.format === '*');
    if (!rule) throw new Error(`No royalty rule for format ${s.format}`);
    units += s.units;
    net += s.netReceipts;
    const base = rule.basis === 'mrp' ? s.mrp * BigInt(s.units) : s.netReceipts;
    royalty += percent(base, rule.pct);
  }
  const recouped = royalty < advanceRemaining ? royalty : advanceRemaining;
  return {
    units,
    netReceipts: net,
    royalty,
    recouped,
    payable: royalty - recouped,
    advanceRemaining: advanceRemaining - recouped,
  };
}
