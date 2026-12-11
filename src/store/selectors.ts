// Every calculated number in the app comes from here. Nothing is stored twice:
// stock balances, item history, machine usage and company ledgers are all worked out
// from the same stock movements (+ company payments / adjustments).

import type { Closing, AttendanceStatus, Category, CompanyEntry, Customer, DB, ExchangeEntry, Item, Move, Order, OrderStatus, Rate, Shift } from '../types';
import { fmtDate } from '../lib/format';
import { salaryCost } from './payroll';

export function byId<T extends { id: string }>(list: T[]): Map<string, T> {
  return new Map(list.map((x) => [x.id, x]));
}

/* ======================= Item names ======================= */

const TITLE_FIELDS = ['name', 'size', 'type', 'code', 'description'] as const;

/** "3MM PLANE 301", "1507", "BOBIN WHITE 3000Y", "Driving Liver" — the item's identifying fields */
export function itemTitle(item: Item, cat?: Category) {
  const order = cat ? cat.fields.filter((f) => f !== 'group' && f !== 'gaz') : [...TITLE_FIELDS];
  const parts = order.map((f) => (item as unknown as Record<string, string | undefined>)[f]).filter(Boolean);
  return parts.length ? parts.join(' · ') : '(no name)';
}

/** "SEQ — 3MM · PLANE · 301" */
export function itemLabel(item: Item, cats: Map<string, Category>) {
  const c = cats.get(item.categoryId);
  return `${c?.name ?? '?'} — ${item.group ? `${item.group} · ` : ''}${itemTitle(item, c)}`;
}

/** Text used to search an item: every field + category name */
export function itemSearchText(item: Item, cats: Map<string, Category>) {
  const c = cats.get(item.categoryId);
  return [c?.name, item.group, item.name, item.size, item.type, item.code, item.description, item.gaz, item.unit].filter(Boolean).join(' ');
}

/* ======================= Stock ======================= */

/** Effect of one movement on the physical stock */
export const moveDelta = (m: Pick<Move, 'kind' | 'qty'>) => (m.kind === 'IN' ? m.qty : m.kind === 'ADJ' ? m.qty : -m.qty);

/** Money value of an IN / RETURN (the rate saved on that movement — never today's rate) */
export const moveAmount = (m: Pick<Move, 'kind' | 'qty' | 'rate'>) => (m.kind === 'IN' || m.kind === 'RETURN' ? round2(m.qty * (m.rate ?? 0)) : 0);

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Stock change of an exchange line: received adds, sent takes away, cash lines none */
export const exchangeDelta = (e: Pick<ExchangeEntry, 'kind' | 'qty'>) => (e.kind === 'RECEIVED' ? e.qty ?? 0 : e.kind === 'SENT' ? -(e.qty ?? 0) : 0);

type StockDB = Pick<DB, 'items' | 'moves'> & { exchange?: ExchangeEntry[] };

export interface StockLine {
  opening: number;
  in: number;
  out: number; // issued to machines
  returned: number; // returned to companies
  adjust: number; // ± corrections
  exchange: number; // ± exchange (received − sent)
  balance: number;
}

/** Opening + IN − OUT − RETURN ± ADJ ± exchange = Balance, per item (optionally only movements up to a date) */
export function stockLines(db: StockDB, upTo?: string) {
  const m = new Map<string, StockLine>(db.items.map((i) => [i.id, { opening: i.openingQty || 0, in: 0, out: 0, returned: 0, adjust: 0, exchange: 0, balance: i.openingQty || 0 }]));
  for (const mv of db.moves) {
    if (upTo && mv.date > upTo) continue;
    const l = m.get(mv.itemId);
    if (!l) continue;
    if (mv.kind === 'IN') l.in += mv.qty;
    else if (mv.kind === 'OUT') l.out += mv.qty;
    else if (mv.kind === 'RETURN') l.returned += mv.qty;
    else l.adjust += mv.qty;
    l.balance += moveDelta(mv);
  }
  for (const e of db.exchange ?? []) {
    if (!e.itemId || (upTo && e.date > upTo)) continue;
    const l = m.get(e.itemId);
    if (!l) continue;
    const d = exchangeDelta(e);
    l.exchange += d;
    l.balance += d;
  }
  for (const l of m.values()) {
    l.balance = round2(l.balance);
    l.exchange = round2(l.exchange);
  }
  return m;
}

export function stockByItem(db: StockDB) {
  const m = new Map<string, number>();
  for (const [id, l] of stockLines(db)) m.set(id, l.balance);
  return m;
}

export const isLow = (item: Item, qty: number) => !!item.minQty && item.minQty > 0 && qty <= item.minQty;

export function lowStock(db: StockDB) {
  const st = stockByItem(db);
  return db.items
    .filter((i) => i.active)
    .map((item) => ({ item, qty: st.get(item.id) || 0 }))
    .filter((x) => isLow(x.item, x.qty))
    .sort((a, b) => a.qty / (a.item.minQty || 1) - b.qty / (b.item.minQty || 1));
}

/**
 * Stock left for an item if `change` is applied (a new or edited movement) and/or `removeId` is taken away.
 * Used to stop stock going below zero.
 */
export function stockAfter(db: StockDB, itemId: string, change?: Move, removeId?: string) {
  const item = db.items.find((i) => i.id === itemId);
  let bal = item?.openingQty || 0;
  for (const mv of db.moves) {
    if (mv.itemId !== itemId) continue;
    if (mv.id === removeId || (change && mv.id === change.id)) continue;
    bal += moveDelta(mv);
  }
  for (const e of db.exchange ?? []) if (e.itemId === itemId && e.id !== removeId) bal += exchangeDelta(e);
  if (change && change.itemId === itemId) bal += moveDelta(change);
  return round2(bal);
}

/* ======================= Rates ======================= */

/** Rates list for an item (newest first), optionally for one company */
export function ratesFor(db: Pick<DB, 'rates'>, itemId: string, companyId?: string | null) {
  return db.rates
    .filter((r) => r.itemId === itemId && (companyId === undefined || (r.companyId ?? null) === (companyId ?? null)))
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
}

/** One rate-list line = one item + company. `current` is the rate in force on `date`
 *  (a rate dated later is not current yet — it is shown as `next`). History is newest first. */
export interface RateLine {
  key: string; // itemId|companyId
  itemId: string;
  companyId?: string;
  current: Rate;
  next?: Rate;
  history: Rate[];
}
export function rateLines(db: Pick<DB, 'rates'>, date: string): RateLine[] {
  const groups = new Map<string, Rate[]>();
  for (const r of db.rates) {
    const k = `${r.itemId}|${r.companyId ?? ''}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  return [...groups].map(([key, list]) => {
    const history = [...list].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
    const inForce = history.find((r) => r.effectiveDate <= date);
    const future = history.filter((r) => r.effectiveDate > date);
    // nothing in force yet → the earliest upcoming rate is the best we have
    const current = inForce ?? future[future.length - 1];
    const next = inForce ? future[future.length - 1] : future[future.length - 2];
    return { key, itemId: current.itemId, companyId: current.companyId, current, next, history };
  });
}

export interface SuggestedRate {
  rate: number;
  source: string; // shown to the user, e.g. "Rate list · ARSHAD · from 01 Nov"
}

/**
 * Rate to suggest on Stock IN for this item, company and date:
 *  1. rate list entry for this company, latest effective on/before the date
 *  2. rate list entry for "any company"
 *  3. the last purchase of this item from this company
 *  4. the last purchase of this item from anyone, or its opening rate
 */
export function suggestRate(db: Pick<DB, 'rates' | 'moves' | 'items' | 'companies'>, itemId: string, companyId: string | undefined, date: string): SuggestedRate | null {
  const onOrBefore = (rs: DB['rates']) => rs.filter((r) => r.effectiveDate <= date).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
  const cname = (id?: string) => db.companies.find((c) => c.id === id)?.name ?? '';
  if (companyId) {
    const r = onOrBefore(db.rates.filter((x) => x.itemId === itemId && x.companyId === companyId));
    if (r) return { rate: r.rate, source: `Rate list · ${cname(companyId)} · from ${fmtDate(r.effectiveDate)}` };
  }
  const any = onOrBefore(db.rates.filter((x) => x.itemId === itemId && !x.companyId));
  if (any) return { rate: any.rate, source: `Rate list · any company · from ${fmtDate(any.effectiveDate)}` };
  const ins = db.moves.filter((m) => m.kind === 'IN' && m.itemId === itemId && m.rate !== undefined && m.date <= date);
  const lastFrom = (list: Move[]) => list.reduce<Move | undefined>((a, m) => (!a || m.date >= a.date ? m : a), undefined);
  const same = companyId ? lastFrom(ins.filter((m) => m.companyId === companyId)) : undefined;
  if (same) return { rate: same.rate!, source: `Last purchase from ${cname(companyId)} · ${fmtDate(same.date)}` };
  const last = lastFrom(ins);
  if (last) return { rate: last.rate!, source: `Last purchase (${cname(last.companyId)}) · ${fmtDate(last.date)}` };
  const item = db.items.find((i) => i.id === itemId);
  if (item?.openingRate) return { rate: item.openingRate, source: 'Opening rate of the item' };
  return null;
}

/**
 * Rate used to estimate stock value: the latest purchase rate, else the latest rate-list rate,
 * else the opening rate. It is an estimate, not an accounting value.
 */
export function valueRate(db: Pick<DB, 'rates' | 'moves' | 'items'> & { closings?: Closing[] }, item: Item): { rate: number; basis: 'purchase' | 'rate list' | 'opening' | 'none' } {
  let best: Move | undefined;
  for (const m of db.moves) if (m.kind === 'IN' && m.itemId === item.id && m.rate !== undefined && (!best || m.date >= best.date)) best = m;
  if (best) return { rate: best.rate!, basis: 'purchase' };
  // purchases of closed months were cleared: their last rate is kept with the closing
  const closed = [...(db.closings ?? [])].sort((a, b) => b.throughDate.localeCompare(a.throughDate)).find((c) => c.summary.lastRates?.[item.id] !== undefined);
  if (closed) return { rate: closed.summary.lastRates[item.id], basis: 'purchase' };
  const r = db.rates.filter((x) => x.itemId === item.id).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
  if (r) return { rate: r.rate, basis: 'rate list' };
  if (item.openingRate) return { rate: item.openingRate, basis: 'opening' };
  return { rate: 0, basis: 'none' };
}

/* ======================= Companies ======================= */

export interface Account {
  opening: number;
  purchases: number; // credits from Stock IN
  returns: number; // debits from returns
  payments: number; // debits from payments
  adjustCredit: number;
  adjustDebit: number;
  credit: number; // total credit incl. opening
  debit: number; // total debit
  balance: number; // payable = credit − debit
}

const emptyAccount = (opening = 0): Account => ({ opening, purchases: 0, returns: 0, payments: 0, adjustCredit: 0, adjustDebit: 0, credit: 0, debit: 0, balance: 0 });

/** Payable per company: Opening + purchases + credit adjustments − returns − payments − debit adjustments */
export function companyAccounts(db: Pick<DB, 'companies' | 'moves' | 'entries'>) {
  const m = new Map(db.companies.map((c) => [c.id, emptyAccount(c.openingBalance || 0)]));
  const get = (id: string) => m.get(id) ?? (m.set(id, emptyAccount()), m.get(id)!);
  for (const mv of db.moves) {
    if (!mv.companyId) continue;
    if (mv.kind === 'IN') get(mv.companyId).purchases += moveAmount(mv);
    if (mv.kind === 'RETURN') get(mv.companyId).returns += moveAmount(mv);
  }
  for (const e of db.entries) {
    const a = get(e.companyId);
    if (e.kind === 'PAYMENT') a.payments += e.amount;
    else if (e.side === 'CREDIT') a.adjustCredit += e.amount;
    else a.adjustDebit += e.amount;
  }
  for (const a of m.values()) {
    a.credit = round2(a.opening + a.purchases + a.adjustCredit);
    a.debit = round2(a.returns + a.payments + a.adjustDebit);
    a.balance = round2(a.credit - a.debit);
  }
  return m;
}

export interface LedgerRow {
  id: string; // unique row key
  date: string;
  bill: string;
  description: string;
  item: string;
  size: string;
  qty?: number;
  rate?: number;
  credit: number;
  debit: number;
  balance: number;
  /** where this line comes from (so it can be opened / corrected) */
  source: { kind: 'opening' } | { kind: 'move'; id: string } | { kind: 'entry'; id: string };
}

/** The company's account, like the Excel ledger: Previous balance + Credit − Debit = Balance */
export function companyLedger(db: Pick<DB, 'companies' | 'moves' | 'entries' | 'items' | 'categories'>, companyId: string): LedgerRow[] {
  const company = db.companies.find((c) => c.id === companyId);
  const items = byId(db.items);
  const cats = byId(db.categories);
  type Pending = Omit<LedgerRow, 'balance'> & { seq: number };
  const rows: Pending[] = [];
  let seq = 0;
  db.moves.forEach((m) => {
    if (m.companyId !== companyId || (m.kind !== 'IN' && m.kind !== 'RETURN')) return;
    const it = items.get(m.itemId);
    const cat = it ? cats.get(it.categoryId) : undefined;
    const amount = moveAmount(m);
    rows.push({
      id: `m-${m.id}`,
      date: m.date,
      bill: m.billNo ?? '',
      description: m.kind === 'IN' ? `${cat?.name ?? 'Material'} received${m.note ? ` — ${m.note}` : ''}` : `RETURN — ${cat?.name ?? ''}${m.note ? ` — ${m.note}` : ''}`,
      item: it ? `${it.group ? `${it.group} · ` : ''}${[it.name, it.type, it.code, it.description].filter(Boolean).join(' · ')}` : '?',
      size: it?.size ?? '',
      qty: m.qty,
      rate: m.rate,
      credit: m.kind === 'IN' ? amount : 0,
      debit: m.kind === 'RETURN' ? amount : 0,
      source: { kind: 'move', id: m.id },
      seq: seq++,
    });
  });
  db.entries.forEach((e: CompanyEntry) => {
    if (e.companyId !== companyId) return;
    const label = e.kind === 'PAYMENT' ? (e.method || 'PAY').toUpperCase() : `ADJUSTMENT (${e.side})`;
    rows.push({
      id: `e-${e.id}`,
      date: e.date,
      bill: e.reference ?? '',
      description: `${label}${e.note ? ` — ${e.note}` : ''}`,
      item: '',
      size: '',
      credit: e.side === 'CREDIT' ? e.amount : 0,
      debit: e.side === 'DEBIT' ? e.amount : 0,
      source: { kind: 'entry', id: e.id },
      seq: seq++,
    });
  });
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
  const out: LedgerRow[] = [];
  let bal = 0;
  if (company && (company.openingBalance || company.openingDate)) {
    bal = company.openingBalance || 0;
    out.push({ id: 'opening', date: company.openingDate ?? '', bill: '', description: 'Opening balance', item: '', size: '', credit: bal > 0 ? bal : 0, debit: bal < 0 ? -bal : 0, balance: bal, source: { kind: 'opening' } });
  }
  for (const { seq: _s, ...r } of rows) {
    bal = round2(bal + r.credit - r.debit);
    out.push({ ...r, balance: bal });
  }
  return out;
}

/* ======================= Machines ======================= */

/** Machine-wise usage: item → machine → quantity issued (only OUT movements, optional date range) */
export function machineUsage(db: Pick<DB, 'moves'>, from?: string, to?: string) {
  const m = new Map<string, Map<string, number>>();
  for (const mv of db.moves) {
    if (mv.kind !== 'OUT' || !mv.machineId) continue;
    if ((from && mv.date < from) || (to && mv.date > to)) continue;
    const row = m.get(mv.itemId) ?? (m.set(mv.itemId, new Map()), m.get(mv.itemId)!);
    row.set(mv.machineId, round2((row.get(mv.machineId) || 0) + mv.qty));
  }
  return m;
}

/* ======================= Orders & customers ======================= */

export const ORDER_STATUSES: OrderStatus[] = ['Pending', 'In Production', 'Completed', 'Delivered', 'Cancelled'];
/** Orders still being worked on */
export const isOpenOrder = (o: Pick<Order, 'status'>) => o.status === 'Pending' || o.status === 'In Production' || o.status === 'Completed';
/** Order value = qty × rate. Cancelled orders are not billed. */
export const orderTotal = (o: Pick<Order, 'qty' | 'rate'>) => round2(o.qty * o.rate);
export const orderBilled = (o: Pick<Order, 'qty' | 'rate' | 'status'>) => (o.status === 'Cancelled' ? 0 : orderTotal(o));
/** Delivery date passed and not delivered yet */
export const isOverdue = (o: Pick<Order, 'deliveryDate' | 'status'>, date: string) => !!o.deliveryDate && o.deliveryDate < date && isOpenOrder(o);

/** Pieces produced for each order (all machines, all days) */
export function producedByOrder(db: Pick<DB, 'production'>) {
  const m = new Map<string, number>();
  for (const p of db.production) m.set(p.orderId, round2((m.get(p.orderId) || 0) + p.qty));
  return m;
}

export interface CustomerAccount {
  opening: number;
  billed: number; // orders
  received: number; // payments
  adjustLess: number; // discounts / corrections that reduce the balance
  adjustMore: number; // extra charges
  balance: number; // receivable = opening + billed + more − received − less
}
const emptyCustomerAccount = (opening = 0): CustomerAccount => ({ opening, billed: 0, received: 0, adjustLess: 0, adjustMore: 0, balance: 0 });

export function customerAccounts(db: Pick<DB, 'customers' | 'orders' | 'receipts'>) {
  const m = new Map(db.customers.map((c) => [c.id, emptyCustomerAccount(c.openingBalance || 0)]));
  const get = (id: string) => m.get(id) ?? (m.set(id, emptyCustomerAccount()), m.get(id)!);
  for (const o of db.orders) get(o.customerId).billed += orderBilled(o);
  for (const r of db.receipts) {
    const a = get(r.customerId);
    if (r.kind === 'PAYMENT') a.received += r.amount;
    else if (r.side === 'CREDIT') a.adjustLess += r.amount;
    else a.adjustMore += r.amount;
  }
  for (const a of m.values()) {
    a.billed = round2(a.billed);
    a.received = round2(a.received);
    a.balance = round2(a.opening + a.billed + a.adjustMore - a.received - a.adjustLess);
  }
  return m;
}

export interface CustomerLedgerRow {
  id: string;
  date: string;
  ref: string; // order no. / payment reference
  description: string;
  design: string;
  qty?: number;
  rate?: number;
  billed: number; // customer owes more
  received: number; // customer owes less
  balance: number;
  source: { kind: 'opening' } | { kind: 'order'; id: string } | { kind: 'receipt'; id: string };
}

/** Customer khata: opening, every order (billed), every payment (received), running balance */
export function customerLedger(db: Pick<DB, 'customers' | 'orders' | 'receipts'>, customerId: string): CustomerLedgerRow[] {
  const customer: Customer | undefined = db.customers.find((c) => c.id === customerId);
  const orders = byId(db.orders);
  type Pending = Omit<CustomerLedgerRow, 'balance'> & { seq: number };
  const rows: Pending[] = [];
  let seq = 0;
  for (const o of db.orders) {
    if (o.customerId !== customerId) continue;
    const cancelled = o.status === 'Cancelled';
    rows.push({
      id: `o-${o.id}`,
      date: o.date,
      ref: o.orderNo,
      description: `Order${o.garment ? ` — ${o.garment}` : ''}${cancelled ? ' (CANCELLED — not billed)' : ''}`,
      design: o.design,
      qty: o.qty,
      rate: o.rate,
      billed: orderBilled(o),
      received: 0,
      source: { kind: 'order', id: o.id },
      seq: seq++,
    });
  }
  for (const r of db.receipts) {
    if (r.customerId !== customerId) continue;
    const label = r.kind === 'PAYMENT' ? `Received — ${r.method || 'Cash'}` : r.side === 'CREDIT' ? 'Discount / less' : 'Extra charge';
    const ord = r.orderId ? orders.get(r.orderId) : undefined;
    rows.push({
      id: `r-${r.id}`,
      date: r.date,
      ref: r.reference ?? '',
      description: `${label}${ord ? ` · for ${ord.orderNo}` : ''}${r.note ? ` — ${r.note}` : ''}`,
      design: '',
      billed: r.side === 'DEBIT' ? r.amount : 0,
      received: r.side === 'CREDIT' ? r.amount : 0,
      source: { kind: 'receipt', id: r.id },
      seq: seq++,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
  const out: CustomerLedgerRow[] = [];
  let bal = 0;
  if (customer && (customer.openingBalance || customer.openingDate)) {
    bal = customer.openingBalance || 0;
    out.push({ id: 'opening', date: customer.openingDate ?? '', ref: '', description: 'Opening balance', design: '', billed: bal > 0 ? bal : 0, received: bal < 0 ? -bal : 0, balance: bal, source: { kind: 'opening' } });
  }
  for (const { seq: _s, ...r } of rows) {
    bal = round2(bal + r.billed - r.received);
    out.push({ ...r, balance: bal });
  }
  return out;
}

/* ======================= Employees: stitches & attendance ======================= */

export const SHIFTS: Shift[] = ['DAY', 'NIGHT'];
export const SHIFT_LABEL: Record<Shift, string> = { DAY: 'Day', NIGHT: 'Night' };
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { PRESENT: 'Present', LATE: 'Late', OFF: 'Off (paid)', LEAVE: 'Absent' };
/** One stitch row per date + machine + shift; one attendance mark per employee per day */
export const stitchId = (date: string, machineId: string, shift: Shift) => `st-${date}-${machineId}-${shift}`;
export const attendanceId = (date: string, employeeId: string) => `at-${date}-${employeeId}`;

export interface EmployeeMonth {
  stitches: number;
  shifts: number; // machine-shifts worked
  day: number;
  night: number;
  present: number;
  late: number;
  off: number;
  leave: number;
}
const emptyMonth = (): EmployeeMonth => ({ stitches: 0, shifts: 0, day: 0, night: 0, present: 0, late: 0, off: 0, leave: 0 });

/** Per employee for one month (YYYY-MM): total stitches, shifts worked and attendance counts */
export function employeeMonth(db: Pick<DB, 'employees' | 'stitches' | 'attendance'>, month: string) {
  const m = new Map(db.employees.map((e) => [e.id, emptyMonth()]));
  const get = (id: string) => m.get(id) ?? (m.set(id, emptyMonth()), m.get(id)!);
  for (const s of db.stitches) {
    if (s.date.slice(0, 7) !== month) continue;
    if (!s.employeeId) continue; // no operator: not anyone's stitches
    const a = get(s.employeeId);
    a.stitches += s.stitches;
    a.shifts++;
    if (s.shift === 'DAY') a.day++;
    else a.night++;
  }
  for (const r of db.attendance) {
    if (r.date.slice(0, 7) !== month) continue;
    const a = get(r.employeeId);
    if (r.status === 'PRESENT') a.present++;
    else if (r.status === 'LATE') a.late++;
    else if (r.status === 'OFF') a.off++;
    else a.leave++;
  }
  return m;
}

/* ======================= Cost of material used ======================= */

export type CostBasis = 'purchase' | 'rate list' | 'opening' | 'later rate' | 'none';

/**
 * The rate at which material issued on a given date is costed:
 *   last purchase on or before that date -> rate list on that date -> opening rate of the item
 *   -> (nothing known yet on that date) the first purchase / rate recorded afterwards.
 * A later price change therefore never changes the cost of earlier days.
 */
export function costBook(db: Pick<DB, 'moves' | 'rates' | 'items'> & { closings?: Closing[] }) {
  type P = { itemId: string; date: string; rate: number };
  const group = (list: P[]) => {
    const m = new Map<string, P[]>();
    for (const x of list) (m.get(x.itemId) ?? m.set(x.itemId, []).get(x.itemId)!).push(x);
    for (const l of m.values()) l.sort((a, b) => a.date.localeCompare(b.date)); // same day: entry order, last wins
    return m;
  };
  const buys = group([
    // last purchase rate of each closed month counts as a purchase on that month's last day
    ...(db.closings ?? []).flatMap((c) => Object.entries(c.summary.lastRates ?? {}).map(([itemId, rate]) => ({ itemId, date: c.throughDate, rate }))),
    ...db.moves.filter((m) => m.kind === 'IN' && m.rate !== undefined).map((m) => ({ itemId: m.itemId, date: m.date, rate: m.rate! })),
  ]);
  const list = group(db.rates.map((r) => ({ itemId: r.itemId, date: r.effectiveDate, rate: r.rate })));
  const opening = new Map(db.items.map((i) => [i.id, i.openingRate]));
  const lastUpTo = (l: P[] | undefined, date: string) => {
    let found: P | undefined;
    for (const x of l ?? []) {
      if (x.date > date) break;
      found = x;
    }
    return found;
  };
  return (itemId: string, date: string): { rate: number; basis: CostBasis } => {
    const b = lastUpTo(buys.get(itemId), date);
    if (b) return { rate: b.rate, basis: 'purchase' };
    const r = lastUpTo(list.get(itemId), date);
    if (r) return { rate: r.rate, basis: 'rate list' };
    const o = opening.get(itemId);
    if (o) return { rate: o, basis: 'opening' };
    const later = buys.get(itemId)?.[0] ?? list.get(itemId)?.[0];
    return later ? { rate: later.rate, basis: 'later rate' } : { rate: 0, basis: 'none' };
  };
}

export interface OutCost {
  id: string;
  move: Move;
  rate: number;
  basis: CostBasis;
  amount: number; // qty x rate
}

/** Every Stock OUT with its rupee cost; `month` (YYYY-MM) limits it to one month */
export function outCosts(db: Pick<DB, 'moves' | 'rates' | 'items'> & { closings?: Closing[] }, month?: string): OutCost[] {
  const rateOf = costBook(db);
  return db.moves
    .filter((m) => m.kind === 'OUT' && (!month || m.date.slice(0, 7) === month))
    .map((move) => {
      const { rate, basis } = rateOf(move.itemId, move.date);
      return { id: move.id, move, rate, basis, amount: round2(move.qty * rate) };
    });
}
export const sumCost = (list: { amount: number }[]) => round2(list.reduce((s, x) => s + x.amount, 0));

/* ======================= Monthly profit ======================= */

export interface MonthProfit {
  billing: number; // customer orders dated in the month (cancelled ones excluded)
  orders: number;
  /** every kind of cost as its own line - operator salaries can be added here later */
  lines: { key: 'materials' | 'expenses' | 'salaries'; label: string; amount: number }[];
  costs: number;
  profit: number;
  unpriced: number; // Stock OUT entries with no rate at all (their cost is missing)
}

export function monthProfit(
  db: Pick<DB, 'orders' | 'moves' | 'rates' | 'items' | 'expenses'> & { closings?: Closing[] } & Partial<Pick<DB, 'employees' | 'stitches' | 'attendance' | 'advances' | 'payroll'>>,
  month: string,
): MonthProfit {
  const orders = db.orders.filter((o) => o.date.slice(0, 7) === month && o.status !== 'Cancelled');
  const billing = round2(orders.reduce((s, o) => s + orderBilled(o), 0));
  const outs = outCosts(db, month);
  const closed = closingOf(db, month);
  const lines: MonthProfit['lines'] = [
    { key: 'materials', label: 'Machine expenses (material & parts used)', amount: round2(sumCost(outs) + (closed?.summary.materials.total ?? 0)) },
    { key: 'expenses', label: 'Daily expenses', amount:sumCost(db.expenses.filter((e) => e.date.slice(0, 7) === month)) },
    {
      key: 'salaries',
      label: 'Staff salaries (operators, helpers, fixed staff)',
      amount: db.employees ? salaryCost({ employees: db.employees, stitches: db.stitches ?? [], attendance: db.attendance ?? [], advances: db.advances, payroll: db.payroll }, month) : 0,
    },
  ];
  const costs = sumCost(lines);
  return { billing, orders: orders.length, lines, costs, profit: round2(billing - costs), unpriced: outs.filter((o) => o.basis === 'none').length + (closed?.summary.materials.unpriced ?? 0) };
}

/** The closing of a month, if "Start new month" closed it */
export function closingOf(db: { closings?: Closing[] }, month: string) {
  return db.closings?.find((c) => c.id === month);
}
/** Error text when a stock / company entry would fall in (or move out of) a closed month, else '' */
export function closedLock(db: { closings?: Closing[] }, date: string, oldDate?: string) {
  const through = (db.closings ?? []).reduce((d, c) => (c.throughDate > d ? c.throughDate : d), '');
  if (!through || (date > through && (!oldDate || oldDate > through))) return '';
  const [y, m] = through.split('-').map(Number);
  const name = (yy: number, mm: number) => new Date(yy, mm - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  return `${name(y, m)} is closed (its entries are in the opening stock and balances). Use a date from ${name(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1)} onwards.`;
}

/** Latest closed month ('' when none) */
export function lastClosedMonth(db: { closings?: Closing[] }) {
  return (db.closings ?? []).reduce((m, c) => (c.id > m ? c.id : m), '');
}
