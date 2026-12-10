// Month-end rollover ("Start new month") and Factory reset.
//
// Start new month clears Stock IN / OUT / returns and company payments / adjustments from the working
// data. Each cleared row is first copied into that month's archive (month_archives), so the yearly
// Excel file can always be made again with every detail. Before clearing, each one is also folded
// into an opening figure, so every balance in the app stays exactly the same:
//   item opening stock     = old opening + IN − OUT − RETURN of the cleared entries
//   company opening balance = old opening + purchases − returns − payments ± adjustments cleared
// Everything else (orders, production, customer payments, expenses, stitches, attendance, payroll,
// stock adjustments, the floor exchange khata) stays in the app as it is. Stock adjustments and floor
// exchange lines are not folded: the balance is opening + every one of them, before and after a close.

import type { Closing, ClosingSummary, CompanyEntry, DB, MonthArchive, Move } from '../types';
import { byId, companyAccounts, costBook, customerAccounts, lastClosedMonth, round2, stockByItem, stockLines, valueRate } from '../store/selectors';
import { addDays, addMonths, currentMonth } from './format';
import { CATALOG_CATEGORIES, catalogItems } from '../data/catalog';
import { TABLES, toRow } from '../store/dbSchema';

/** Kinds of stock entry that are cleared (and archived) when a month is closed. */
const EXPORTED_KINDS = new Set<Move['kind']>(['IN', 'OUT', 'RETURN']);

export const monthStart = (ym: string) => `${ym}-01`;
export const monthEnd = (ym: string) => addDays(monthStart(addMonths(ym, 1)), -1);

export interface ItemCarry { id: string; old: number; new: number }
export interface CompanyCarry { id: string; old: number; new: number; date: string }

export interface RolloverPlan {
  month: string; // last month being closed
  through: string; // its last day
  nextMonth: string;
  /** months (oldest first) that have entries being cleared (each gets its archive) */
  months: string[];
  stock: Move[];
  entries: CompanyEntry[];
  items: ItemCarry[];
  companies: CompanyCarry[];
  closings: Closing[];
  /** every cleared row, one archive per closed month (kept in the database for the yearly Excel) */
  archives: MonthArchive[];
  /** what is carried / kept (for the preview) */
  carried: { items: number; itemsWithStock: number; stockValue: number; payable: number; receivable: number; companies: number; customers: number };
  kept: { adjustments: number; exchange: number; orders: number; openOrders: number; production: number; receipts: number; expenses: number; stitches: number; attendance: number; rates: number; employees: number; machines: number };
}

/** Months that may be closed now (oldest first): after the last closed month and before the current month. */
export function closableMonths(db: DB, now = currentMonth()) {
  const last = lastClosedMonth(db);
  const prev = addMonths(now, -1);
  if (last && last >= prev) return [];
  const dates = [...db.moves.filter((m) => EXPORTED_KINDS.has(m.kind)).map((m) => m.date), ...db.entries.map((e) => e.date)].filter((d) => d.slice(0, 7) <= prev && (!last || d.slice(0, 7) > last));
  const earliest = dates.length ? dates.reduce((x, y) => (x < y ? x : y)).slice(0, 7) : prev;
  const out: string[] = [];
  for (let m = last ? addMonths(last, 1) : earliest; m <= prev; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function planRollover(db: DB, month: string): RolloverPlan {
  const last = lastClosedMonth(db);
  if (last && month <= last) throw new Error(`${month} is already closed`);
  if (month >= currentMonth()) throw new Error('Only a month that has ended can be closed');
  const through = monthEnd(month);
  const stock = db.moves.filter((m) => EXPORTED_KINDS.has(m.kind) && m.date <= through);
  const entries = db.entries.filter((e) => e.date <= through);

  // ---- opening stock: fold the cleared entries in ----
  const folded = stockLines({ items: db.items, moves: stock });
  const items: ItemCarry[] = db.items
    .map((i) => ({ id: i.id, old: i.openingQty || 0, new: folded.get(i.id)!.balance }))
    .filter((x) => x.new !== x.old);

  // ---- company opening balances ----
  const acc = companyAccounts({ companies: db.companies, moves: stock, entries });
  const nextStart = monthStart(addMonths(month, 1));
  const companies: CompanyCarry[] = db.companies
    .map((c) => ({ id: c.id, old: c.openingBalance || 0, new: acc.get(c.id)!.balance, date: nextStart }))
    .filter((x) => x.new !== x.old);

  // ---- one closing record per month being closed ----
  const rateOf = costBook(db);
  const cats = byId(db.categories);
  const itemCat = new Map(db.items.map((i) => [i.id, cats.get(i.categoryId)?.id ?? '']));
  const months = [...new Set([...stock.map((m) => m.date.slice(0, 7)), ...entries.map((e) => e.date.slice(0, 7))])].filter((m) => !last || m > last).sort();
  const closingMonths = [...new Set([...months, month])].sort();
  const lastRates = (ym: string) => {
    const r: Record<string, number> = {};
    for (const m of stock.filter((x) => x.kind === 'IN' && x.rate !== undefined && x.date.slice(0, 7) === ym).sort((a, b) => a.date.localeCompare(b.date))) r[m.itemId] = m.rate!;
    return r;
  };
  const closings: Closing[] = closingMonths.map((ym) => {
    const outs = stock.filter((m) => m.kind === 'OUT' && m.date.slice(0, 7) === ym);
    const materials: ClosingSummary['materials'] = { total: 0, byMachine: {}, byMachineCategory: {}, unpriced: 0 };
    for (const m of outs) {
      const { rate, basis } = rateOf(m.itemId, m.date);
      if (basis === 'none') materials.unpriced++;
      const amount = round2(m.qty * rate);
      const mid = m.machineId ?? '';
      const cid = itemCat.get(m.itemId) ?? '';
      materials.total = round2(materials.total + amount);
      materials.byMachine[mid] = round2((materials.byMachine[mid] ?? 0) + amount);
      const per = (materials.byMachineCategory[mid] ??= {});
      per[cid] = round2((per[cid] ?? 0) + amount);
    }
    return {
      id: ym,
      throughDate: monthEnd(ym),
      summary: {
        materials,
        lastRates: lastRates(ym),
        cleared: { stock: stock.filter((m) => m.date.slice(0, 7) === ym).length, entries: entries.filter((e) => e.date.slice(0, 7) === ym).length },
      },
    };
  });

  // ---- archives: every cleared row, filed under its month ----
  // (a stray row dated in an already closed month goes with the first month closed now)
  const fileUnder = (d: string) => (closingMonths.includes(d.slice(0, 7)) ? d.slice(0, 7) : closingMonths[0]);
  const itemsById = byId(db.items);
  const coById = byId(db.companies);
  const archives: MonthArchive[] = closingMonths.map((ym) => {
    const mv = stock.filter((m) => fileUnder(m.date) === ym);
    const en = entries.filter((e) => fileUnder(e.date) === ym);
    const isLast = ym === closingMonths[closingMonths.length - 1];
    const coIds = new Set([...mv.map((m) => m.companyId ?? ''), ...en.map((e) => e.companyId), ...(isLast ? companies.map((c) => c.id) : [])]);
    const itIds = new Set([...mv.map((m) => m.itemId), ...(isLast ? items.map((i) => i.id) : [])]);
    return {
      id: ym,
      data: {
        v: 1,
        moves: mv,
        entries: en,
        ...(isLast
          ? {
              items: items.map((x) => ({ id: x.id, old: x.old })),
              companies: companies.map((x) => ({ id: x.id, old: x.old, ...(coById.get(x.id)?.openingDate ? { oldDate: coById.get(x.id)!.openingDate } : {}) })),
            }
          : {}),
        snap: {
          items: [...itIds].map((id) => itemsById.get(id)).filter((x): x is NonNullable<typeof x> => !!x),
          companies: [...coIds].map((id) => coById.get(id)).filter((x): x is NonNullable<typeof x> => !!x),
        },
      },
    };
  });
  if (archives.reduce((n, a) => n + a.data.moves.length, 0) !== stock.length || archives.reduce((n, a) => n + a.data.entries.length, 0) !== entries.length) {
    throw new Error('Month archive does not match the rows being cleared');
  }

  // figures carried into the next month (stored with the last closing, for the record)
  const after = applyRollover(db, { items, companies, stock, entries, closings, archives } as RolloverPlan);
  const st = stockByItem(after);
  const stockValue = round2(after.items.filter((i) => i.active).reduce((s, i) => s + (st.get(i.id) || 0) * valueRate(after, i).rate, 0));
  const payable = round2([...companyAccounts(after).values()].reduce((s, a) => s + Math.max(0, a.balance), 0));
  const receivable = round2([...customerAccounts(db).values()].reduce((s, a) => s + Math.max(0, a.balance), 0));
  closings[closings.length - 1].summary.carried = { stockValue, payable };

  const stockNow = stockByItem(db);
  const open = new Set(['Pending', 'In Production', 'Completed']);
  return {
    month,
    through,
    nextMonth: addMonths(month, 1),
    months,
    stock,
    entries,
    items,
    companies,
    closings,
    archives,
    carried: {
      items: db.items.length,
      itemsWithStock: db.items.filter((i) => (stockNow.get(i.id) || 0) !== 0).length,
      stockValue,
      payable,
      receivable,
      companies: db.companies.length,
      customers: db.customers.length,
    },
    kept: {
      adjustments: db.moves.filter((m) => m.kind === 'ADJ' && m.date <= through).length,
      exchange: (db.exchange ?? []).length,
      orders: db.orders.length,
      openOrders: db.orders.filter((o) => open.has(o.status)).length,
      production: db.production.length,
      receipts: db.receipts.length,
      expenses: db.expenses.length,
      stitches: db.stitches.length,
      attendance: db.attendance.length,
      rates: db.rates.length,
      employees: db.employees.length,
      machines: db.machines.length,
    },
  };
}

/** The data after the rollover (used for the local demo, the tests and the preview figures). */
export function applyRollover(db: DB, plan: RolloverPlan): DB {
  const itemNew = new Map(plan.items.map((x) => [x.id, x.new]));
  const coNew = new Map(plan.companies.map((x) => [x.id, x]));
  const gone = new Set(plan.stock.map((m) => m.id));
  const goneE = new Set(plan.entries.map((e) => e.id));
  return {
    ...db,
    items: db.items.map((i) => (itemNew.has(i.id) ? { ...i, openingQty: itemNew.get(i.id)! } : i)),
    companies: db.companies.map((c) => (coNew.has(c.id) ? { ...c, openingBalance: coNew.get(c.id)!.new, openingDate: coNew.get(c.id)!.date } : c)),
    moves: db.moves.filter((m) => !gone.has(m.id)),
    entries: db.entries.filter((e) => !goneE.has(e.id)),
    closings: [...db.closings, ...plan.closings],
    archives: [...(db.archives ?? []), ...plan.archives],
  };
}

/** What is sent to the database function (rows in database column names). */
export function rolloverPayload(plan: RolloverPlan) {
  return {
    through: plan.through,
    stock: plan.stock.map((m) => ({ id: m.id, item_id: m.itemId, type: m.kind, qty: m.qty, rate: m.rate ?? null, company_id: m.companyId ?? null, date: m.date })),
    entries: plan.entries.map((e) => ({ id: e.id, supplier_id: e.companyId, kind: e.kind, side: e.side, amount: e.amount, date: e.date })),
    items: plan.items,
    companies: plan.companies,
    closings: plan.closings.map((c) => ({ id: c.id, through: c.throughDate, summary: c.summary })),
    archives: plan.archives.map((a) => ({ id: a.id, data: a.data })),
  };
}

/* ======================= Factory reset ======================= */

/** Everything removed; the original catalogue back at zero stock; factory name and machines kept. */
export function applyFactoryReset(db: DB): DB {
  return {
    settings: { ...db.settings, isSample: false },
    categories: CATALOG_CATEGORIES.map((c) => ({ ...c })),
    machines: db.machines,
    items: catalogItems(),
    companies: [],
    rates: [],
    moves: [],
    entries: [],
    customers: [],
    orders: [],
    production: [],
    receipts: [],
    employees: [],
    stitches: [],
    attendance: [],
    advances: [],
    payroll: [],
    expenses: [],
    closings: [],
    archives: [],
    partners: [],
    exchange: [],
  };
}

export function factoryResetPayload() {
  const catDef = TABLES.find((t) => t.key === 'categories')!;
  const itemDef = TABLES.find((t) => t.key === 'items')!;
  return {
    confirm: 'RESET',
    categories: CATALOG_CATEGORIES.map((c) => toRow(catDef, c as never)),
    items: catalogItems().map((i) => toRow(itemDef, i as never)),
  };
}

/** Short, plain message for a database error */
export function closeError(e: unknown) {
  const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e);
  if (/month_archives|close_months|factory_reset|function .* does not exist|schema cache/i.test(msg) && /not|find|exist/i.test(msg)) return 'The database needs the month-end update first (supabase/migrations/20261204000009_month_archives.sql). Nothing was changed.';
  if (msg.includes('ALREADY_CLOSED')) return 'This month is already closed. Nothing was changed.';
  if (msg.includes('CHANGED')) return 'Records changed while you were looking at the preview (another device or a late save). Nothing was changed — reload the page and try again.';
  return `Could not finish: ${msg}. Nothing was changed.`;
}
