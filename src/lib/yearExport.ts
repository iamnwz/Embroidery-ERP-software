// Yearly master Excel workbook (.xlsx) — the factory's history book.
//
//   * one tab per month ("Nov 26", "Dec 26", "Jan 27" …), each month's complete record stacked down
//     ONE sheet: profit summary, stock & inventory movement, companies, customers & orders,
//     staff payroll & advances, daily expenses
//   * a Summary tab in front with every month side by side
// Closed months are put back together from their archives (see ../lib/history.ts), so the file can be
// made again at any time with every detail. Tables have a green header row, thin grid lines and
// totals with SUM formulas; calculated columns are real Excel formulas (with their values stored too),
// so the file still adds up if a number is changed in Excel.

import ExcelJS from 'exceljs';
import type { DB, PayType } from '../types';
import {
  byId, closingOf, companyAccounts, costBook, customerAccounts, itemTitle, monthProfit, moveAmount, orderBilled, round2, stockLines, valueRate,
} from '../store/selectors';
import { payrollMonth } from '../store/payroll';
import { EXCHANGE_LABEL, balanceEffect, balanceWords, exchangeValue, isMaterial, partnerAccount } from '../store/exchange';
import { fullHistory, summaryOnlyMonths } from './history';
import { monthTab, type ExportChoice } from './yearMonths';

export { exportChoices, monthTab, monthsWithData, yearFileName, type ExportChoice } from './yearMonths';
import { addDays, addMonths, currentMonth, fmtDate, fmtMonth, today } from './format';

/* ---------- look ---------- */
const FONT = 'Arial';
const GREEN = 'FF1E7145';
const GREEN_SOFT = 'FFEAF4EE';
const GREEN_DARK = 'FF14503A';
const ZEBRA = 'FFF7F9F8';
const GRID = 'FFD5DBD8';
const GREY_TEXT = 'FF6B7370';
const RED = 'FFC0362C';
const MONEY = '#,##0;[Red]-#,##0';
const INT = '#,##0';
const DEC = '#,##0.00';
const DATE = 'dd-mmm-yyyy';

type Kind = 'text' | 'int' | 'qty' | 'money' | 'date';
/** A formula cell: `f` builds the formula for its row number, `v` is the value we already know. */
interface F {
  f: (row: number) => string;
  v: number | string;
}
type V = string | number | null | undefined | F;
interface ColDef {
  header: string;
  kind?: Kind;
  total?: boolean;
}
interface TableOpts {
  title?: string;
  /** first column of the table (1 = A) */
  at?: number;
  cols: ColDef[];
  rows: V[][];
  empty?: string;
  filter?: boolean; // add filter buttons (one table per sheet)
  freeze?: boolean; // keep the header visible when scrolling
  rowStyle?: (i: number) => { red?: boolean } | undefined;
}

const isF = (v: V): v is F => typeof v === 'object' && v !== null && 'f' in v;
export const colLetter = (n: number) => {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};
const excelDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const thin = (argb = GRID) => ({ style: 'thin' as const, color: { argb } });

/** A line of a label / amount block (profit summary and the like) */
interface KV {
  label: string;
  value: number | F;
  note?: string;
  kind?: 'money' | 'int';
  strong?: boolean;
}

/** Writes title + tables down a worksheet, keeping track of the current row. */
class SheetWriter {
  row = 1;
  headerRows: number[] = [];
  ws: ExcelJS.Worksheet;
  widths: number[];
  constructor(ws: ExcelJS.Worksheet, widths: number[]) {
    this.ws = ws;
    this.widths = widths;
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  }

  title(title: string, subtitle: string) {
    const t = this.ws.getCell(this.row, 1);
    t.value = title;
    t.font = { name: FONT, size: 15, bold: true, color: { argb: GREEN } };
    this.ws.getRow(this.row).height = 24;
    this.row++;
    const s = this.ws.getCell(this.row, 1);
    s.value = subtitle;
    s.font = { name: FONT, size: 10, color: { argb: GREY_TEXT } };
    this.row += 2;
  }

  note(text: string) {
    const c = this.ws.getCell(this.row, 1);
    c.value = text;
    c.font = { name: FONT, size: 9, italic: true, color: { argb: GREY_TEXT } };
    this.row++;
  }

  gap(n = 1) {
    this.row += n;
  }

  /** A dark band across the sheet that starts a new part of the month */
  section(text: string) {
    const ws = this.ws;
    const n = this.widths.length;
    if (this.row > 4) this.row++;
    ws.mergeCells(this.row, 1, this.row, n);
    const c = ws.getCell(this.row, 1);
    c.value = text.toUpperCase();
    c.font = { name: FONT, size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN_DARK } };
    c.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(this.row).height = 26;
    this.row += 2;
  }

  /** Label (A:B) · amount (C) · note (D:H) lines. `value` may be a formula; `rowOf(k)` is the row of line k. */
  kv(title: string | undefined, lines: ((rowOf: (k: number) => number) => KV)[]) {
    const ws = this.ws;
    if (title) {
      const c = ws.getCell(this.row, 1);
      c.value = title;
      c.font = { name: FONT, size: 11, bold: true, color: { argb: 'FF1A1E1C' } };
      this.row++;
    }
    const first = this.row;
    const rowOf = (k: number) => first + k;
    lines.forEach((make, k) => {
      const l = make(rowOf);
      const r = this.row;
      ws.mergeCells(r, 1, r, 2);
      ws.mergeCells(r, 4, r, 8);
      const a = ws.getCell(r, 1);
      const b = ws.getCell(r, 3);
      const n = ws.getCell(r, 4);
      a.value = l.label;
      b.value = isF(l.value) ? ({ formula: l.value.f(r), result: l.value.v } as ExcelJS.CellFormulaValue) : l.value;
      b.numFmt = l.kind === 'int' ? INT : MONEY;
      n.value = l.note ?? null;
      const fill = l.strong ? { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: GREEN_SOFT } } : k % 2 ? { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: ZEBRA } } : undefined;
      for (const [c, col] of [[a, 1], [b, 3], [n, 4]] as const) {
        c.font = { name: FONT, size: col === 4 ? 9 : 10, bold: l.strong && col !== 4, color: col === 4 ? { argb: GREY_TEXT } : undefined };
        c.alignment = { vertical: 'middle', horizontal: col === 3 ? 'right' : 'left', indent: col === 3 ? 0 : 1 };
        c.border = l.strong ? { top: { style: 'medium', color: { argb: GREEN } }, bottom: thin(GREEN), left: thin(), right: thin() } : { bottom: thin(), left: thin(), right: thin(), top: k === 0 ? thin() : undefined };
        if (fill) c.fill = fill;
      }
      ws.getRow(r).height = 19;
      this.row++;
    });
    return { first, last: this.row - 1 };
  }

  table(o: TableOpts) {
    const ws = this.ws;
    const n = o.cols.length;
    const c0 = o.at ?? 1;
    if (o.title) {
      const c = ws.getCell(this.row, c0);
      c.value = o.title;
      c.font = { name: FONT, size: 11, bold: true, color: { argb: 'FF1A1E1C' } };
      this.row++;
    }
    // header
    const hr = this.row;
    this.headerRows.push(hr);
    o.cols.forEach((col, i) => {
      const c = ws.getCell(hr, i + c0);
      c.value = col.header;
      c.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      c.alignment = { vertical: 'middle', horizontal: col.kind && col.kind !== 'text' ? 'right' : 'left', wrapText: true, indent: col.kind && col.kind !== 'text' ? 0 : 1 };
      c.border = { top: thin(GREEN), bottom: thin(GREEN), left: thin(GREEN), right: thin(GREEN) };
    });
    // tall enough for headers that wrap onto a second (or third) line
    const lines = Math.max(1, ...o.cols.map((col, i) => Math.ceil((col.header.length * 1.1) / Math.max(4, (this.widths[i + c0 - 1] ?? 10) - 2))));
    ws.getRow(hr).height = lines > 1 ? 14 * lines + 6 : 22;
    this.row++;

    const first = this.row;
    if (o.rows.length === 0) {
      const c = ws.getCell(this.row, c0);
      c.value = o.empty ?? 'No records for this month';
      c.font = { name: FONT, size: 10, italic: true, color: { argb: GREY_TEXT } };
      ws.mergeCells(this.row, c0, this.row, c0 + n - 1);
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.border = { bottom: thin(), left: thin(), right: thin() };
      ws.getRow(this.row).height = 22;
      this.row++;
      return { header: hr, first, last: first - 1, total: 0 };
    }

    o.rows.forEach((vals, i) => {
      const r = this.row;
      const red = o.rowStyle?.(i)?.red;
      o.cols.forEach((col, j) => {
        const c = ws.getCell(r, j + c0);
        const v = vals[j];
        const kind = col.kind ?? 'text';
        // whole numbers typed as text (order no. 1001, design 120) are stored as numbers,
        // otherwise Excel marks them with a green "number stored as text" warning
        const plainNumber = kind === 'text' && typeof v === 'string' && /^[1-9]\d{0,13}$/.test(v);
        if (isF(v)) c.value = { formula: v.f(r), result: v.v } as ExcelJS.CellFormulaValue;
        else if (v === null || v === undefined || v === '') c.value = null;
        else if (kind === 'date' && typeof v === 'string') c.value = excelDate(v);
        else if (plainNumber) c.value = Number(v);
        else c.value = v;
        const known = isF(v) ? v.v : v;
        c.numFmt = kind === 'money' ? MONEY : kind === 'int' ? INT : kind === 'date' ? DATE : kind === 'qty' ? (typeof known === 'number' && !Number.isInteger(known) ? DEC : INT) : plainNumber ? '0' : 'General';
        c.font = { name: FONT, size: 10, color: red ? { argb: RED } : undefined, bold: red ? true : undefined };
        c.alignment = { vertical: 'middle', horizontal: kind === 'text' ? 'left' : 'right', indent: kind === 'text' ? 1 : 0 };
        c.border = { bottom: thin(), left: thin(), right: thin() };
        if (i % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA } };
      });
      ws.getRow(r).height = 18;
      this.row++;
    });
    const last = this.row - 1;

    // totals row with SUM formulas
    let total = 0;
    if (o.cols.some((c) => c.total)) {
      total = this.row;
      o.cols.forEach((col, j) => {
        const c = ws.getCell(total, j + c0);
        if (col.total) {
          const L = colLetter(j + c0);
          const sum = o.rows.reduce((s, vals) => {
            const v = vals[j];
            const x = isF(v) ? v.v : v;
            return s + (typeof x === 'number' ? x : 0);
          }, 0);
          c.value = { formula: `SUM(${L}${first}:${L}${last})`, result: sum } as ExcelJS.CellFormulaValue;
          c.numFmt = col.kind === 'money' ? MONEY : col.kind === 'qty' && !Number.isInteger(sum) ? DEC : INT;
          c.alignment = { horizontal: 'right', vertical: 'middle' };
        } else if (j === 0) {
          c.value = 'Total';
          c.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
        }
        c.font = { name: FONT, size: 10, bold: true };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN_SOFT } };
        c.border = { top: { style: 'medium', color: { argb: GREEN } }, bottom: thin(GREEN), left: thin(), right: thin() };
      });
      ws.getRow(total).height = 20;
      this.row++;
    }

    if (o.filter) ws.autoFilter = { from: { row: hr, column: c0 }, to: { row: last, column: c0 + n - 1 } };
    if (o.freeze) ws.views = [{ state: 'frozen', ySplit: hr, xSplit: 0, topLeftCell: `A${hr + 1}`, activeCell: `A${hr + 1}`, showGridLines: false }];
    return { header: hr, first, last, total };
  }

  finish(printTitle: string, repeatHeader = true) {
    const ws = this.ws;
    if (!ws.views?.length) ws.views = [{ showGridLines: false }];
    ws.pageSetup = {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
      printTitlesRow: repeatHeader && this.headerRows.length ? `${this.headerRows[0]}:${this.headerRows[0]}` : undefined,
    };
    ws.headerFooter = { oddFooter: `&L&8${printTitle.replace(/&/g, '&&')}&R&8Page &P of &N` };
  }
}

/* ---------- the workbook ---------- */

const PAY_GROUP: Record<PayType, string> = { STITCH: 'Operator', DAILY: 'Helper / daily', FIXED: 'Fixed salary' };
const PAY_ORDER: Record<string, number> = { STITCH: 0, DAILY: 1, FIXED: 2 };
/** Column widths shared by every month sheet (A … M) */
const MONTH_COLS = [13, 30, 15, 14, 12, 12, 12, 12, 13, 13, 13, 13, 10];

interface MonthTotals {
  month: string;
  billing: number;
  materials: number;
  expenses: number;
  salaries: number;
  costs: number;
  profit: number;
  stockValue: number;
  payable: number;
  receivable: number;
}

export async function buildYearWorkbook(db: DB, choice: ExportChoice): Promise<ExcelJS.Workbook> {
  const factory = db.settings.factoryName || 'Factory';
  const h = fullHistory(db);
  const summaryOnly = summaryOnlyMonths(db);
  const months = choice.months;

  const cats = byId(h.categories);
  const items = byId(h.items);
  const companies = byId(h.companies);
  const machines = byId(h.machines);
  const customers = byId(h.customers);
  const orders = byId(h.orders);
  const employees = byId(h.employees);
  const rateOf = costBook(h);
  const catName = (iid: string) => cats.get(items.get(iid)?.categoryId ?? '')?.name ?? '';
  const title = (iid: string) => {
    const it = items.get(iid);
    return it ? `${it.group ? `${it.group} · ` : ''}${itemTitle(it, cats.get(it.categoryId))}` : '?';
  };
  const itemName = (iid: string) => `${catName(iid)} · ${title(iid)}`;
  const coName = (id?: string) => companies.get(id ?? '')?.name ?? '';
  const cuName = (id?: string) => customers.get(id ?? '')?.name ?? '';
  const mName = (id?: string) => machines.get(id ?? '')?.name ?? '';
  const sortedItems = [...h.items].sort((a, b) => (cats.get(a.categoryId)?.sort ?? 99) - (cats.get(b.categoryId)?.sort ?? 99) || title(a.id).localeCompare(title(b.id), undefined, { numeric: true }));
  const machineList = (used: Set<string>) => h.machines.filter((m) => m.active || used.has(m.id));

  const wb = new ExcelJS.Workbook();
  wb.creator = factory;
  wb.created = new Date();
  wb.title = `${factory} — ${choice.label}`;
  wb.calcProperties = { fullCalcOnLoad: true };

  const summaryWs = wb.addWorksheet('Summary', { properties: { tabColor: { argb: GREEN_DARK }, defaultRowHeight: 18 } });
  const totals: MonthTotals[] = [];

  for (const month of months) {
    const monthName = fmtMonth(month);
    const start = `${month}-01`;
    const next = `${addMonths(month, 1)}-01`;
    const end = addDays(next, -1);
    const inMonth = (d: string) => d >= start && d < next;
    const closed = closingOf(db, month);
    const onlySummary = summaryOnly.has(month);
    const footer = `${factory} — ${monthName}`;
    const ws = wb.addWorksheet(monthTab(month), { properties: { tabColor: { argb: closed ? GREEN : 'FFB7C9BF' }, defaultRowHeight: 18 } });
    const w = new SheetWriter(ws, MONTH_COLS);
    const state = closed ? 'Closed month (Start new month)' : month >= currentMonth() ? 'Current month — figures can still change' : 'Open month — not closed yet';
    w.title(`${factory} — ${monthName}`, `1 – ${Number(end.slice(8))} ${monthName}  ·  ${state}  ·  Made ${fmtDate(today())}${db.settings.isSample ? '  ·  SAMPLE DATA' : ''}`);

    /* ----- figures of the month ----- */
    const p = monthProfit(h, month);
    const ins = h.moves.filter((m) => (m.kind === 'IN' || m.kind === 'RETURN') && inMonth(m.date)).sort((a, b) => a.date.localeCompare(b.date));
    const outs = h.moves.filter((m) => m.kind === 'OUT' && inMonth(m.date)).sort((a, b) => a.date.localeCompare(b.date));
    const adjs = h.moves.filter((m) => m.kind === 'ADJ' && inMonth(m.date)).sort((a, b) => a.date.localeCompare(b.date));
    const pay = payrollMonth(h, month).filter((r) => r.payType || r.advances || r.broughtForward);
    const advances = (h.advances ?? []).filter((a) => inMonth(a.date) && a.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
    const receiptsM = h.receipts.filter((r) => inMonth(r.date)).sort((a, b) => a.date.localeCompare(b.date));
    const entriesM = h.entries.filter((e) => inMonth(e.date));

    const open = stockLines(h, addDays(start, -1));
    const close = stockLines(h, end);
    const movesToEnd = { ...h, moves: h.moves.filter((m) => m.date <= end) };
    const stockRows = sortedItems
      .map((i) => {
        const a = open.get(i.id)!;
        const b = close.get(i.id)!;
        const rate = valueRate(movesToEnd, i).rate;
        return { i, opening: a.balance, inQ: round2(b.in - a.in), outQ: round2(b.out - a.out), ret: round2(b.returned - a.returned), adj: round2(b.adjust - a.adjust), exchange: round2(b.exchange - a.exchange), closing: b.balance, rate, low: !!i.minQty && b.balance <= i.minQty };
      })
      .filter((x) => x.opening || x.inQ || x.outQ || x.ret || x.adj || x.exchange || x.closing);
    const stockValue = round2(stockRows.reduce((s, x) => s + x.closing * x.rate, 0));
    const before = companyAccounts({ ...h, moves: h.moves.filter((m) => m.date < start), entries: h.entries.filter((e) => e.date < start) });
    const until = companyAccounts({ ...h, moves: h.moves.filter((m) => m.date < next), entries: h.entries.filter((e) => e.date < next) });
    const payable = round2([...until.values()].reduce((s, a) => s + Math.max(0, a.balance), 0));
    const cBefore = customerAccounts({ ...h, orders: h.orders.filter((o) => o.date < start), receipts: h.receipts.filter((r) => r.date < start) });
    const cUntil = customerAccounts({ ...h, orders: h.orders.filter((o) => o.date < next), receipts: h.receipts.filter((r) => r.date < next) });
    const receivable = round2([...cUntil.values()].reduce((s, a) => s + Math.max(0, a.balance), 0));

    const line = (k: string) => p.lines.find((l) => l.key === k)?.amount ?? 0;
    totals.push({ month, billing: p.billing, materials: line('materials'), expenses: line('expenses'), salaries: line('salaries'), costs: p.costs, profit: p.profit, stockValue, payable, receivable });

    /* ===== 1. Monthly profit ===== */
    w.section('1  Monthly profit summary');
    const nLines = p.lines.length;
    const lineNote: Record<string, string> = { materials: 'Stock OUT × purchase rate — see part 2', expenses: 'See part 6', salaries: 'Gross pay — see part 5' };
    w.kv(undefined, [
      () => ({ label: 'Customer billing (orders booked)', value: p.billing, note: `${p.orders} order${p.orders === 1 ? '' : 's'} dated this month · cancelled orders not counted` }),
      ...p.lines.map((l) => () => ({ label: l.label, value: l.amount, note: lineNote[l.key] })),
      (rowOf) => ({ label: 'Total costs', value: { f: () => `SUM(C${rowOf(1)}:C${rowOf(nLines)})`, v: p.costs }, strong: true }),
      (rowOf) => ({ label: p.profit >= 0 ? 'Profit' : 'Loss', value: { f: () => `C${rowOf(0)}-C${rowOf(nLines + 1)}`, v: p.profit }, strong: true, note: p.unpriced ? `${p.unpriced} Stock OUT line(s) have no rate — their cost is missing` : undefined }),
    ]);
    w.gap();
    w.kv('Month-end position', [
      () => ({ label: 'Stock value at month end', value: stockValue, note: 'Estimate: closing stock × latest purchase rate' }),
      () => ({ label: 'Payable to companies', value: payable, note: 'Balance owed on the last day of the month' }),
      () => ({ label: 'Receivable from customers', value: receivable, note: 'Balance to receive on the last day of the month' }),
      () => ({ label: 'Paid to companies', value: round2(entriesM.filter((e) => e.kind === 'PAYMENT').reduce((s, e) => s + e.amount, 0)) }),
      () => ({ label: 'Received from customers', value: round2(receiptsM.filter((r) => r.kind === 'PAYMENT').reduce((s, r) => s + r.amount, 0)) }),
      () => ({ label: 'Advances given to staff', value: round2(advances.reduce((s, a) => s + a.amount, 0)) }),
      () => ({ label: 'Net salary payable', value: round2(pay.reduce((s, r) => s + r.net, 0)), note: 'Gross − advances + earlier balance' }),
    ]);

    /* ===== 2. Stock ===== */
    w.section('2  Stock & inventory movement');
    if (onlySummary) {
      w.note('This month was closed before detailed records were kept for closed months — only its totals are known (machine material cost is in part 1).');
    } else {
      w.table({
        title: 'Stock statement',
        cols: [
          { header: 'Category' }, { header: 'Item' }, { header: 'Unit' },
          { header: 'Opening', kind: 'qty' }, { header: 'IN', kind: 'qty' }, { header: 'OUT', kind: 'qty' }, { header: 'Returned', kind: 'qty' }, { header: 'Adjusted', kind: 'qty' }, { header: 'Exchange ±', kind: 'qty' },
          { header: 'Closing', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Value (Rs)', kind: 'money', total: true }, { header: 'Status' },
        ],
        rows: stockRows.map((x) => [
          catName(x.i.id), title(x.i.id), x.i.unit ?? '', x.opening, x.inQ, x.outQ, x.ret, x.adj, x.exchange,
          { f: (r) => `D${r}+E${r}-F${r}-G${r}+H${r}+I${r}`, v: x.closing },
          x.rate,
          { f: (r) => `J${r}*K${r}`, v: round2(x.closing * x.rate) },
          x.low ? 'LOW' : 'OK',
        ]),
        rowStyle: (k) => (stockRows[k].low ? { red: true } : undefined),
        empty: 'No stock and no movement this month',
      });
      w.note('Opening (1st) + IN − OUT − Returned ± Adjusted ± Exchange = Closing (last day). Items with no stock and no movement are left out.');
      w.gap();

      w.table({
        title: 'Stock IN — material received (and returns to companies)',
        cols: [{ header: 'Date', kind: 'date' }, { header: 'Item' }, { header: 'Company' }, { header: 'Bill' }, { header: 'Type' }, { header: 'Qty', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Amount (Rs)', kind: 'money', total: true }, { header: 'Notes' }],
        rows: ins.map((m) => [m.date, itemName(m.itemId), coName(m.companyId), m.billNo ?? '', m.kind, m.qty, m.rate ?? 0, { f: (r) => `IF(E${r}="RETURN",-1,1)*F${r}*G${r}`, v: m.kind === 'IN' ? moveAmount(m) : -moveAmount(m) }, m.note ?? '']),
        empty: `Nothing received in ${monthName}`,
      });
      w.gap();

      const outRows = outs.map((m) => ({ m, rate: rateOf(m.itemId, m.date).rate }));
      w.table({
        title: 'Stock OUT — material issued to machines',
        cols: [{ header: 'Date', kind: 'date' }, { header: 'Item' }, { header: 'Machine' }, { header: 'Unit' }, { header: 'Qty', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Cost (Rs)', kind: 'money', total: true }, { header: 'Notes' }],
        rows: outRows.map(({ m, rate }) => [m.date, itemName(m.itemId), mName(m.machineId), items.get(m.itemId)?.unit ?? '', m.qty, rate, { f: (r) => `E${r}*F${r}`, v: round2(m.qty * rate) }, m.note ?? '']),
        empty: `Nothing issued in ${monthName}`,
      });
      w.note('Cost = Qty × the purchase rate on that day. The total is the machine expense in part 1.');
      w.gap();

      const ms = machineList(new Set(outs.map((o) => o.machineId ?? '')));
      const ids = [...new Set(outs.map((o) => o.itemId))].sort((a, b) => catName(a).localeCompare(catName(b)) || title(a).localeCompare(title(b), undefined, { numeric: true }));
      w.table({
        title: 'Machine-wise material usage',
        cols: [{ header: 'Category' }, { header: 'Item' }, { header: 'Unit' }, ...ms.map((m) => ({ header: m.name, kind: 'qty' as const })), { header: 'Total', kind: 'qty' as const }],
        rows: ids.map((iid) => {
          const per = ms.map((m) => round2(outs.filter((o) => o.itemId === iid && o.machineId === m.id).reduce((s, o) => s + o.qty, 0)));
          return [catName(iid), title(iid), items.get(iid)?.unit ?? '', ...per.map((v) => v || null), { f: (r: number) => `SUM(D${r}:${colLetter(3 + ms.length)}${r})`, v: round2(per.reduce((s, v) => s + v, 0)) }];
        }),
        empty: `No material issued in ${monthName}`,
      });
      if (adjs.length) {
        w.gap();
        w.table({
          title: 'Stock corrections',
          cols: [{ header: 'Date', kind: 'date' }, { header: 'Item' }, { header: 'Unit' }, { header: 'Qty (±)', kind: 'qty' }, { header: 'Notes' }],
          rows: adjs.map((m) => [m.date, itemName(m.itemId), items.get(m.itemId)?.unit ?? '', m.qty, m.note ?? '']),
        });
      }
    }

    /* ===== 3. Companies ===== */
    w.section('3  Companies / suppliers');
    if (onlySummary) {
      w.note('Company entries of this month were cleared before detailed records were kept — the balances carried forward are in the next month’s opening.');
    } else {
      const coRows = h.companies
        .map((c) => {
          const a = before.get(c.id)!;
          const b = until.get(c.id)!;
          return { c, opening: a.balance, credit: round2(b.purchases + b.adjustCredit - a.purchases - a.adjustCredit), other: round2(b.returns + b.adjustDebit - a.returns - a.adjustDebit), pays: round2(b.payments - a.payments), closing: b.balance };
        })
        .filter((x) => x.opening || x.credit || x.other || x.pays)
        .sort((x, y) => y.closing - x.closing);
      w.table({
        title: 'Company balances',
        at: 2,
        cols: [{ header: 'Company' }, { header: 'Opening (Rs)', kind: 'money', total: true }, { header: 'Purchases (Rs)', kind: 'money', total: true }, { header: 'Returns / other (Rs)', kind: 'money', total: true }, { header: 'Payments (Rs)', kind: 'money', total: true }, { header: 'Payable (Rs)', kind: 'money', total: true }],
        rows: coRows.map((x) => [x.c.name, x.opening, x.credit, x.other, x.pays, { f: (r) => `C${r}+D${r}-E${r}-F${r}`, v: x.closing }]),
        empty: 'No company activity',
      });
      w.note('Payable = Opening (balance on the 1st) + Purchases − Returns / other debit − Payments.');
      w.gap();

      // one ledger line per bill (all items of a bill together) and per payment
      type L = { date: string; company: string; ref: string; entry: string; method: string; credit: number; debit: number; lines: number; note: string };
      const bills = new Map<string, L>();
      for (const m of ins) {
        const key = `${m.date}|${m.companyId}|${m.billNo ?? ''}|${m.kind}`;
        const l = bills.get(key) ?? bills.set(key, { date: m.date, company: coName(m.companyId), ref: m.billNo ?? '', entry: m.kind === 'IN' ? 'Material received' : 'Returned', method: '', credit: 0, debit: 0, lines: 0, note: '' }).get(key)!;
        if (m.kind === 'IN') l.credit = round2(l.credit + moveAmount(m));
        else l.debit = round2(l.debit + moveAmount(m));
        l.lines++;
        l.note = `${l.lines} item line${l.lines === 1 ? '' : 's'}`;
      }
      const ledger: L[] = [
        ...bills.values(),
        ...entriesM.map((e) => ({ date: e.date, company: coName(e.companyId), ref: e.reference ?? '', entry: e.kind === 'PAYMENT' ? 'Payment' : `Adjustment (${e.side === 'CREDIT' ? 'more' : 'less'})`, method: e.method ?? '', credit: e.side === 'CREDIT' ? e.amount : 0, debit: e.side === 'DEBIT' ? e.amount : 0, lines: 0, note: e.note ?? '' })),
      ].sort((a, b) => a.date.localeCompare(b.date) || a.company.localeCompare(b.company));
      w.table({
        title: 'Company ledger — bills and payments',
        cols: [{ header: 'Date', kind: 'date' }, { header: 'Company' }, { header: 'Bill / Ref' }, { header: 'Entry' }, { header: 'Method' }, { header: 'Credit (Rs)', kind: 'money', total: true }, { header: 'Debit (Rs)', kind: 'money', total: true }, { header: 'Notes' }],
        rows: ledger.map((l) => [l.date, l.company, l.ref, l.entry, l.method, l.credit || null, l.debit || null, l.note]),
        empty: `No bills or payments in ${monthName}`,
      });
      w.note('Credit = the factory owes more (bills). Debit = it owes less (payments, returns).');
    }

    /* ===== 4. Customers & orders ===== */
    w.section('4  Customers & orders');
    const made = new Map<string, number>();
    for (const pr of h.production) if (pr.date < next) made.set(pr.orderId, round2((made.get(pr.orderId) ?? 0) + pr.qty));
    const ordersM = h.orders.filter((o) => inMonth(o.date)).sort((a, b) => a.date.localeCompare(b.date) || a.orderNo.localeCompare(b.orderNo, undefined, { numeric: true }));
    w.table({
      title: 'Orders booked this month',
      cols: [{ header: 'Date', kind: 'date' }, { header: 'Customer' }, { header: 'Order no.' }, { header: 'Design' }, { header: 'Garment' }, { header: 'Qty', kind: 'int', total: true }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Amount (Rs)', kind: 'money', total: true }, { header: 'Made by month end', kind: 'int' }, { header: 'Status (now)' }, { header: 'Delivery', kind: 'date' }],
      rows: ordersM.map((o) => [o.date, cuName(o.customerId), o.orderNo, o.design, o.garment ?? '', o.qty, o.rate, { f: (r) => `IF(J${r}="Cancelled",0,F${r}*G${r})`, v: orderBilled(o) }, made.get(o.id) ?? 0, o.status, o.deliveryDate ?? '']),
      empty: `No orders booked in ${monthName}`,
    });
    w.gap();

    const prodM = h.production.filter((x) => inMonth(x.date));
    const pms = machineList(new Set(prodM.map((x) => x.machineId)));
    const pOrders = [...new Set(prodM.map((x) => x.orderId))].sort((a, b) => (orders.get(a)?.orderNo ?? '').localeCompare(orders.get(b)?.orderNo ?? '', undefined, { numeric: true }));
    w.table({
      title: 'Production this month (pieces, machine-wise)',
      cols: [{ header: 'Order no.' }, { header: 'Customer · design' }, ...pms.map((m) => ({ header: m.name, kind: 'int' as const, total: true })), { header: 'Total', kind: 'int' as const, total: true }],
      rows: pOrders.map((oid) => {
        const o = orders.get(oid);
        const per = pms.map((m) => round2(prodM.filter((x) => x.orderId === oid && x.machineId === m.id).reduce((s, x) => s + x.qty, 0)));
        return [o?.orderNo ?? '?', o ? `${cuName(o.customerId)} · ${o.design}` : '', ...per.map((v) => v || null), { f: (r: number) => `SUM(C${r}:${colLetter(2 + pms.length)}${r})`, v: round2(per.reduce((s, v) => s + v, 0)) }];
      }),
      empty: `No production entered in ${monthName}`,
    });
    w.gap();

    const cuRows = h.customers
      .map((c) => {
        const a = cBefore.get(c.id)!;
        const b = cUntil.get(c.id)!;
        return { c, opening: a.balance, billed: round2(b.billed - a.billed), received: round2(b.received - a.received), other: round2(b.adjustMore - a.adjustMore - (b.adjustLess - a.adjustLess)), closing: b.balance };
      })
      .filter((x) => x.opening || x.billed || x.received || x.other)
      .sort((x, y) => y.closing - x.closing);
    w.table({
      title: 'Customer accounts',
      at: 2,
      cols: [{ header: 'Customer' }, { header: 'Opening (Rs)', kind: 'money', total: true }, { header: 'Billed (Rs)', kind: 'money', total: true }, { header: 'Received (Rs)', kind: 'money', total: true }, { header: 'Other ± (Rs)', kind: 'money', total: true }, { header: 'Receivable (Rs)', kind: 'money', total: true }],
      rows: cuRows.map((x) => [x.c.name, x.opening, x.billed, x.received, x.other, { f: (r) => `C${r}+D${r}-E${r}+F${r}`, v: x.closing }]),
      empty: 'No customer activity',
    });
    w.note('Receivable = Opening (balance on the 1st) + Billed − Received ± discounts / extra charges.');
    w.gap();
    w.table({
      title: 'Payments received and other customer entries',
      cols: [{ header: 'Date', kind: 'date' }, { header: 'Customer' }, { header: 'Order no.' }, { header: 'Entry' }, { header: 'Method' }, { header: 'Received / less (Rs)', kind: 'money', total: true }, { header: 'Charged more (Rs)', kind: 'money', total: true }, { header: 'Notes' }],
      rows: receiptsM.map((r) => [r.date, cuName(r.customerId), orders.get(r.orderId ?? '')?.orderNo ?? '', r.kind === 'PAYMENT' ? 'Payment' : r.side === 'CREDIT' ? 'Discount / less' : 'Extra charge', r.method ?? '', r.side === 'CREDIT' ? r.amount : null, r.side === 'DEBIT' ? r.amount : null, [r.reference, r.note].filter(Boolean).join(' · ')]),
      empty: `No customer payments in ${monthName}`,
    });

    /* ===== 5. Staff ===== */
    w.section('5  Staff payroll & advances');
    const payRows = [...pay].sort((a, b) => (PAY_ORDER[a.payType ?? ''] ?? 9) - (PAY_ORDER[b.payType ?? ''] ?? 9) || a.employee.name.localeCompare(b.employee.name));
    w.table({
      title: 'Pay sheet',
      cols: [
        { header: 'Pay type' }, { header: 'Name' }, { header: 'Days paid', kind: 'int' }, { header: 'Stitches', kind: 'int', total: true }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Pay (Rs)', kind: 'money', total: true },
        { header: 'Bonus (Rs)', kind: 'money', total: true }, { header: 'Extra (Rs)', kind: 'money', total: true }, { header: 'Gross (Rs)', kind: 'money', total: true }, { header: 'Advances (Rs)', kind: 'money', total: true },
        { header: 'Earlier balance (Rs)', kind: 'money', total: true }, { header: 'Net (Rs)', kind: 'money', total: true }, { header: 'Paid' },
      ],
      rows: payRows.map((r) => [
        r.payType ? PAY_GROUP[r.payType] : 'Not set', `${r.employee.name}${r.employee.role ? ` (${r.employee.role})` : ''}`, r.paidDays, r.stitches || null, r.rate || null, r.base, r.bonus || null, r.extra || null,
        { f: (x) => `F${x}+G${x}+H${x}`, v: r.gross }, r.advances || null, r.broughtForward || null,
        { f: (x) => `I${x}-J${x}+K${x}`, v: r.net }, r.paid ? `Yes${r.entry?.paidDate ? ` ${fmtDate(r.entry.paidDate)}` : ''}` : r.net > 0 ? 'No' : '',
      ]),
      rowStyle: (k) => (payRows[k].net < 0 ? { red: true } : undefined),
      empty: `No staff records in ${monthName}`,
    });
    w.note('Operators: stitches ÷ 100,000 × rate + a bonus per shift by the operator’s bonus rules (the highest rule a shift reaches; usual rule 4 lakh → Rs 100). Helpers: (present + paid off days) × daily rate. Net = Gross − Advances + earlier balance; a minus carries into the next month.');
    w.gap();
    w.table({
      title: 'Advances given',
      cols: [{ header: '#' }, { header: 'Date', kind: 'date' }, { header: 'Name' }, { header: 'ADV (Rs)', kind: 'money', total: true }, { header: 'Checked' }, { header: 'Notes' }],
      rows: advances.map((a, i) => [i + 1, a.date, employees.get(a.employeeId)?.name ?? '?', a.amount, a.checked ? '✓' : '', a.note ?? '']),
      empty: `No advances in ${monthName}`,
    });
    w.gap();
    const stM = h.stitches.filter((x) => inMonth(x.date));
    const sms = machineList(new Set(stM.map((x) => x.machineId)));
    w.table({
      title: 'Stitch production by machine',
      at: 2,
      cols: [{ header: 'Machine' }, { header: 'Day shifts', kind: 'int', total: true }, { header: 'Night shifts', kind: 'int', total: true }, { header: 'Stitches', kind: 'int', total: true }, { header: 'No operator', kind: 'int', total: true }],
      rows: sms
        .map((m) => {
          const l = stM.filter((x) => x.machineId === m.id);
          return [m.name, l.filter((x) => x.shift === 'DAY').length, l.filter((x) => x.shift === 'NIGHT').length, l.reduce((s, x) => s + x.stitches, 0), l.filter((x) => !x.employeeId).length] as V[];
        })
        .filter((r) => r[3]),
      empty: `No stitches entered in ${monthName}`,
    });

    /* ===== 6. Expenses ===== */
    w.section('6  Daily expenses');
    const exM = h.expenses.filter((e) => inMonth(e.date)).sort((a, b) => a.date.localeCompare(b.date));
    const byCat = new Map<string, { n: number; amount: number }>();
    for (const e of exM) {
      const c = byCat.get(e.category) ?? byCat.set(e.category, { n: 0, amount: 0 }).get(e.category)!;
      c.n++;
      c.amount = round2(c.amount + e.amount);
    }
    w.table({
      title: 'By category',
      at: 2,
      cols: [{ header: 'Category' }, { header: 'Entries', kind: 'int', total: true }, { header: 'Amount (Rs)', kind: 'money', total: true }],
      rows: [...byCat.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([c, x]) => [c, x.n, x.amount]),
      empty: `No expenses in ${monthName}`,
    });
    w.gap();
    w.table({
      title: 'Every expense',
      cols: [{ header: 'Date', kind: 'date' }, { header: 'Description' }, { header: 'Category' }, { header: 'Amount (Rs)', kind: 'money', total: true }, { header: 'Notes' }],
      rows: exM.map((e) => [e.date, e.description ?? '', e.category, e.amount, e.note ?? '']),
      empty: `No expenses in ${monthName}`,
    });
    /* ===== 7. Exchange with partners (kept apart from profit) ===== */
    const fxPartners = (h.partners ?? []).filter((p) => p.active || (h.exchange ?? []).some((e) => e.partnerId === p.id));
    if (fxPartners.length) {
      w.section('7  Exchange — not part of profit');
      const dayBefore = addDays(start, -1);
      for (const fp of fxPartners) {
        const a0 = partnerAccount(h, fp.id, dayBefore);
        const a1 = partnerAccount(h, fp.id, end);
        const words = (b: number) => `${balanceWords(b, fp)} ${b ? `Rs ${Math.abs(b).toLocaleString('en-US')}` : ''}`.trim();
        w.kv(fp.name, [
          () => ({ label: 'Balance on the 1st', value: a0.balance, note: words(a0.balance) }),
          () => ({ label: 'Material sent this month', value: round2(a1.sent - a0.sent) }),
          () => ({ label: 'Material received this month', value: round2(a1.received - a0.received) }),
          () => ({ label: 'Cash we paid this month', value: round2(a1.paid - a0.paid) }),
          () => ({ label: 'Cash we got this month', value: round2(a1.got - a0.got) }),
          () => ({ label: 'Balance on the last day', value: a1.balance, strong: true, note: words(a1.balance) }),
        ]);
        w.gap();
        let bal = a0.balance;
        const lines = (h.exchange ?? [])
          .map((e, k) => ({ e, k }))
          .filter((x) => x.e.partnerId === fp.id && inMonth(x.e.date))
          .sort((x, y) => x.e.date.localeCompare(y.e.date) || x.k - y.k)
          .map(({ e }) => {
            const eff = balanceEffect(e);
            bal = round2(bal + eff);
            return { e, eff, bal };
          });
        w.table({
          title: `${fp.name} — every entry`,
          cols: [{ header: 'Date', kind: 'date' }, { header: 'Entry' }, { header: 'Item / paid by' }, { header: 'Qty', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'We gave (Rs)', kind: 'money', total: true }, { header: 'We got (Rs)', kind: 'money', total: true }, { header: 'Balance (Rs)', kind: 'money' }, { header: 'Notes' }],
          rows: lines.map(({ e, eff, bal: b }) => [
            e.date,
            EXCHANGE_LABEL[e.kind],
            isMaterial(e.kind) ? (e.itemId ? itemName(e.itemId) : '') : (e.method ?? ''),
            isMaterial(e.kind) ? e.qty ?? 0 : null,
            isMaterial(e.kind) ? e.rate ?? 0 : null,
            eff > 0 ? exchangeValue(e) : null,
            eff < 0 ? exchangeValue(e) : null,
            b,
            e.note ?? '',
          ]),
          empty: `No exchange with ${fp.name} in ${monthName}`,
        });
        w.note('Balance: + they owe us, − we owe them. Material lines changed stock (part 2, “Exchange ±”); none of this is in profit, expenses, company payables or customer billing.');
        w.gap();
      }
    }

    if (db.settings.isSample) {
      w.gap();
      w.note('NOTE: this file was made from SAMPLE data, not the factory’s real records.');
    }
    ws.views = [{ state: 'frozen', ySplit: 2, xSplit: 0, topLeftCell: 'A3', activeCell: 'A3', showGridLines: false }];
    w.finish(footer, false);
  }

  /* ===== Summary tab: every month side by side ===== */
  {
    const w = new SheetWriter(summaryWs, [12, 15, 15, 15, 15, 15, 15, 16, 16, 16]);
    const span = months.length ? `${fmtMonth(months[0])} – ${fmtMonth(months[months.length - 1])}` : 'No records yet';
    w.title(`${factory} — ${choice.label}`, `${span}  ·  one tab per month  ·  Made ${fmtDate(today())}${db.settings.isSample ? '  ·  SAMPLE DATA' : ''}`);
    const t = w.table({
      title: 'Month by month',
      cols: [
        { header: 'Month' }, { header: 'Billing (Rs)', kind: 'money', total: true }, { header: 'Machine material (Rs)', kind: 'money', total: true }, { header: 'Daily expenses (Rs)', kind: 'money', total: true },
        { header: 'Salaries (Rs)', kind: 'money', total: true }, { header: 'Total costs (Rs)', kind: 'money', total: true }, { header: 'Profit (Rs)', kind: 'money', total: true },
        { header: 'Stock value at end (Rs)', kind: 'money' }, { header: 'Payable at end (Rs)', kind: 'money' }, { header: 'Receivable at end (Rs)', kind: 'money' },
      ],
      rows: totals.map((x) => [monthTab(x.month), x.billing, x.materials, x.expenses, x.salaries, { f: (r) => `C${r}+D${r}+E${r}`, v: x.costs }, { f: (r) => `B${r}-F${r}`, v: x.profit }, x.stockValue, x.payable, x.receivable]),
      rowStyle: (k) => (totals[k].profit < 0 ? { red: true } : undefined),
      empty: 'No records yet',
      freeze: true,
    });
    // month names open their tab
    totals.forEach((x, k) => {
      const c = summaryWs.getCell(t.first + k, 1);
      c.value = { text: monthTab(x.month), hyperlink: `#'${monthTab(x.month)}'!A1` };
      c.font = { name: FONT, size: 10, bold: true, color: { argb: GREEN }, underline: true };
    });
    w.gap();
    w.note('Click a month to open its tab. Each month tab has, from top to bottom: 1 Monthly profit · 2 Stock & inventory · 3 Companies · 4 Customers & orders · 5 Staff payroll & advances · 6 Daily expenses · 7 Exchange (when used; never part of profit).');
    w.note('Stock value, payable and receivable are the balances on the last day of each month.');
    w.finish(`${factory} — ${choice.label}`);
  }

  return wb;
}
