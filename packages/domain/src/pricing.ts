import { type Minor, mulDecimal, percent } from './money';

export interface RateCardItem {
  kind: string; // reel, video, post, article, podcast, ad, trailer
  format?: string;
  unitPrice: Minor;
  vatPct: string;
}

export interface DeliverableInput {
  kind: string;
  format?: string;
  qty: number;
}

export interface QuoteLineCalc {
  description: string;
  qty: string;
  unitPrice: Minor;
  vatPct: string;
  net: Minor;
  vat: Minor;
  total: Minor;
}

export interface QuoteCalc {
  lines: QuoteLineCalc[];
  subtotal: Minor;
  vat: Minor;
  total: Minor;
}

export function calcLine(description: string, qty: string, unitPrice: Minor, vatPct: string): QuoteLineCalc {
  const net = mulDecimal(unitPrice, qty);
  const vat = percent(net, vatPct);
  return { description, qty, unitPrice, vatPct, net, vat, total: net + vat };
}

export function sumLines(lines: QuoteLineCalc[]): QuoteCalc {
  let subtotal = 0n;
  let vat = 0n;
  for (const l of lines) {
    subtotal += l.net;
    vat += l.vat;
  }
  return { lines, subtotal, vat, total: subtotal + vat };
}

/** Rate card x deliverables -> auto quotation (spec Stage 1 "Quote"). */
export function quoteFromRateCard(deliverables: DeliverableInput[], card: RateCardItem[]): QuoteCalc {
  const lines = deliverables.map((d) => {
    const item =
      card.find((c) => c.kind === d.kind && c.format === d.format) ?? card.find((c) => c.kind === d.kind && !c.format);
    if (!item) throw new Error(`No rate card entry for ${d.kind}${d.format ? ' ' + d.format : ''}`);
    return calcLine(`${d.kind}${d.format ? ' ' + d.format : ''}`, String(d.qty), item.unitPrice, item.vatPct);
  });
  return sumLines(lines);
}

/** Extra revision rounds beyond included_revisions create billable change-order lines. */
export function extraRevisionRounds(revisionCount: number, included: number): number {
  return Math.max(0, revisionCount - included);
}

/** Pass-through promotion spend + management fee %. */
export function passThrough(spend: Minor, feePct: string): { spend: Minor; fee: Minor; total: Minor } {
  const fee = percent(spend, feePct);
  return { spend, fee, total: spend + fee };
}

/** Job P&L = revenue - (labour + AI cost + spend). */
export function jobProfit(p: { revenue: Minor; labour: Minor; ai: Minor; spend: Minor }): Minor {
  return p.revenue - p.labour - p.ai - p.spend;
}
