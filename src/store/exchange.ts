// The exchange khata: material lent to / borrowed from partners (another floor, a relative's unit,
// a friendly company), and cash settled with them. Kept apart from everything else: these lines move stock,
// and nothing here is counted in Monthly Profit, expenses, company payables or customer billing.
//
// Balance sign: + = they owe us, − = we owe them.
//   material sent + cash we paid   → +
//   material received + cash we got → −

import type { DB, ExchangeKind, ExchangeEntry, ExchangePartner } from '../types';
import { round2 } from './selectors';

export const EXCHANGE_LABEL: Record<ExchangeKind, string> = { SENT: 'Material sent', RECEIVED: 'Material received', PAID: 'Cash paid', GOT: 'Cash received' };
export const EXCHANGE_SHORT: Record<ExchangeKind, string> = { SENT: 'Sent', RECEIVED: 'Received', PAID: 'Cash paid', GOT: 'Cash got' };
export const isMaterial = (k: ExchangeKind) => k === 'SENT' || k === 'RECEIVED';

/** Rupee value of one line (always positive): qty × rate for material, the amount for cash */
export const exchangeValue = (e: Pick<ExchangeEntry, 'kind' | 'qty' | 'rate' | 'amount'>) => (isMaterial(e.kind) ? round2((e.qty ?? 0) * (e.rate ?? 0)) : round2(e.amount ?? 0));

/** What one line does to the balance (+ they owe us more) */
export const balanceEffect = (e: Pick<ExchangeEntry, 'kind' | 'qty' | 'rate' | 'amount'>) => (e.kind === 'SENT' || e.kind === 'PAID' ? 1 : -1) * exchangeValue(e);

export interface PartnerAccount {
  opening: number;
  sent: number; // value of material sent
  received: number; // value of material received
  paid: number; // cash we paid them
  got: number; // cash we got from them
  balance: number; // + they owe us, − we owe them
  lines: number;
}

type ExDB = Pick<DB, 'partners' | 'exchange'>;

/** One partner's account, optionally only up to (and including) a date */
export function partnerAccount(db: ExDB, partnerId: string, upTo?: string): PartnerAccount {
  const p = db.partners.find((x) => x.id === partnerId);
  const a: PartnerAccount = { opening: p?.openingBalance || 0, sent: 0, received: 0, paid: 0, got: 0, balance: 0, lines: 0 };
  for (const e of db.exchange) {
    if (e.partnerId !== partnerId || (upTo && e.date > upTo)) continue;
    const v = exchangeValue(e);
    if (e.kind === 'SENT') a.sent += v;
    else if (e.kind === 'RECEIVED') a.received += v;
    else if (e.kind === 'PAID') a.paid += v;
    else a.got += v;
    a.lines++;
  }
  a.sent = round2(a.sent);
  a.received = round2(a.received);
  a.paid = round2(a.paid);
  a.got = round2(a.got);
  a.balance = round2(a.opening + a.sent + a.paid - a.received - a.got);
  return a;
}

export interface KhataRow {
  entry: ExchangeEntry;
  value: number;
  effect: number; // + / −
  balance: number; // running balance after this line
}

/** Date-wise khata with a running balance (oldest first; same-day lines in the order they were entered) */
export function partnerKhata(db: ExDB, partnerId: string): KhataRow[] {
  const p = db.partners.find((x) => x.id === partnerId);
  let bal = p?.openingBalance || 0;
  return db.exchange
    .map((e, i) => ({ e, i }))
    .filter((x) => x.e.partnerId === partnerId)
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || a.i - b.i)
    .map(({ e }) => {
      const effect = balanceEffect(e);
      bal = round2(bal + effect);
      return { entry: e, value: exchangeValue(e), effect, balance: bal };
    });
}

/** "RAZA owes us" / "We owe RAZA" / "Settled" */
export function balanceWords(balance: number, p?: Pick<ExchangePartner, 'name'>) {
  const name = p?.name || 'them';
  if (balance > 0) return `${name} owes us`;
  if (balance < 0) return `We owe ${name}`;
  return 'All settled';
}

/** The rate typed last time for this item with this partner (to save typing) */
export function lastExchangeRate(db: ExDB, partnerId: string, itemId: string) {
  return [...db.exchange]
    .filter((e) => e.partnerId === partnerId && e.itemId === itemId && e.rate !== undefined)
    .sort((a, b) => b.date.localeCompare(a.date))[0]?.rate;
}
