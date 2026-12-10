// Which months go in the yearly Excel file, and what the tabs and the file are called.
// Kept apart from ./yearExport so screens can use it without loading the Excel library.

import type { DB } from '../types';
import { fullHistory } from './history';
import { currentMonth } from './format';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Tab name of a month: 2026-11 -> "Nov 26" */
export const monthTab = (ym: string) => `${MON[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

/** Every month (oldest first) that has any record, closed months included */
export function monthsWithData(db: DB): string[] {
  const h = fullHistory(db);
  const set = new Set<string>();
  const add = (d?: string) => d && /^\d{4}-\d{2}/.test(d) && set.add(d.slice(0, 7));
  for (const list of [h.moves, h.entries, h.orders, h.production, h.receipts, h.stitches, h.attendance, h.advances ?? [], h.expenses, h.exchange ?? []]) for (const x of list) add(x.date);
  for (const p of h.payroll ?? []) add(p.month);
  for (const c of h.closings) add(c.id);
  return [...set].sort();
}

export interface ExportChoice {
  key: string; // '2026' or 'all'
  label: string;
  months: string[];
}

/** Choices for the download: each calendar year that has records (newest first), then everything */
export function exportChoices(db: DB): ExportChoice[] {
  const months = monthsWithData(db);
  const years = [...new Set(months.map((m) => m.slice(0, 4)))].sort().reverse();
  const out: ExportChoice[] = years.map((y) => ({ key: y, label: `Year ${y}`, months: months.filter((m) => m.startsWith(y)) }));
  if (years.length > 1) out.push({ key: 'all', label: 'Every month (all years)', months });
  if (!out.length) out.push({ key: currentMonth().slice(0, 4), label: `Year ${currentMonth().slice(0, 4)}`, months: [] });
  return out;
}

export function yearFileName(db: DB, choice: ExportChoice) {
  const name = (db.settings.factoryName || 'Factory').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  const span = choice.key === 'all' && choice.months.length ? `${monthTab(choice.months[0]).replace(' ', '')}-to-${monthTab(choice.months[choice.months.length - 1]).replace(' ', '')}` : choice.key;
  return `Yearly-Record-${span}_${name}.xlsx`;
}

