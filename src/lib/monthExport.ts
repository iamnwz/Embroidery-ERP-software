// Month-end Excel workbook (.xlsx) — one month of stock and company accounts in one tidy file.
// Every sheet: title, month, a green header row, thin grid lines, totals with SUM formulas,
// frozen header, filter buttons and print setup. Calculated columns are real Excel formulas
// (with their values stored too), so the file still adds up if a number is changed in Excel.

import ExcelJS from 'exceljs';
import type { DB } from '../types';
import { byId, companyAccounts, itemTitle, moveAmount, round2, stockLines, valueRate } from '../store/selectors';
import { addDays, addMonths, fmtDate, fmtMonth, today } from './format';

/* ---------- look ---------- */
const FONT = 'Arial';
const GREEN = 'FF1E7145';
const GREEN_SOFT = 'FFEAF4EE';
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

  table(o: TableOpts) {
    const ws = this.ws;
    const n = o.cols.length;
    if (o.title) {
      const c = ws.getCell(this.row, 1);
      c.value = o.title;
      c.font = { name: FONT, size: 11, bold: true, color: { argb: 'FF1A1E1C' } };
      this.row++;
    }
    // header
    const hr = this.row;
    this.headerRows.push(hr);
    o.cols.forEach((col, i) => {
      const c = ws.getCell(hr, i + 1);
      c.value = col.header;
      c.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } };
      c.alignment = { vertical: 'middle', horizontal: col.kind && col.kind !== 'text' ? 'right' : 'left', wrapText: true, indent: col.kind && col.kind !== 'text' ? 0 : 1 };
      c.border = { top: thin(GREEN), bottom: thin(GREEN), left: thin(GREEN), right: thin(GREEN) };
    });
    // tall enough for headers that wrap onto a second (or third) line
    const lines = Math.max(1, ...o.cols.map((col, i) => Math.ceil((col.header.length * 1.1) / Math.max(4, (this.widths[i] ?? 10) - 2))));
    ws.getRow(hr).height = lines > 1 ? 14 * lines + 6 : 22;
    this.row++;

    const first = this.row;
    if (o.rows.length === 0) {
      const c = ws.getCell(this.row, 1);
      c.value = o.empty ?? 'No records for this month';
      c.font = { name: FONT, size: 10, italic: true, color: { argb: GREY_TEXT } };
      ws.mergeCells(this.row, 1, this.row, n);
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
        const c = ws.getCell(r, j + 1);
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
        const c = ws.getCell(total, j + 1);
        if (col.total) {
          const L = colLetter(j + 1);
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

    if (o.filter) ws.autoFilter = { from: { row: hr, column: 1 }, to: { row: last, column: n } };
    if (o.freeze) ws.views = [{ state: 'frozen', ySplit: hr, xSplit: 0, topLeftCell: `A${hr + 1}`, activeCell: `A${hr + 1}`, showGridLines: false }];
    return { header: hr, first, last, total };
  }

  finish(printTitle: string) {
    const ws = this.ws;
    if (!ws.views?.length) ws.views = [{ showGridLines: false }];
    ws.pageSetup = {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
      printTitlesRow: this.headerRows.length ? `${this.headerRows[0]}:${this.headerRows[0]}` : undefined,
    };
    ws.headerFooter = { oddFooter: `&L&8${printTitle.replace(/&/g, '&&')}&R&8Page &P of &N` };
  }
}

/* ---------- the workbook ---------- */

export function exportFileName(db: DB, month: string) {
  const name = (db.settings.factoryName || 'Factory').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  const [y, m] = month.split('-');
  return `Stock-${y}-${m}-${fmtMonth(month).split(' ')[0]}_${name}.xlsx`;
}

export async function buildMonthWorkbook(db: DB, month: string): Promise<ExcelJS.Workbook> {
  const factory = db.settings.factoryName || 'Factory';
  const monthName = fmtMonth(month);
  const start = `${month}-01`;
  const next = `${addMonths(month, 1)}-01`;
  const end = addDays(next, -1);
  const inMonth = (d: string) => d >= start && d < next;
  const sub = `${monthName}  ·  1 – ${Number(end.slice(8))} ${monthName.split(' ')[0]}  ·  Exported ${fmtDate(today())}${db.settings.isSample ? '  ·  SAMPLE DATA' : ''}`;
  const footer = `${factory} — ${monthName}`;

  const cats = byId(db.categories);
  const items = byId(db.items);
  const companies = byId(db.companies);
  const machines = byId(db.machines);
  const catName = (iid: string) => cats.get(items.get(iid)?.categoryId ?? '')?.name ?? '';
  const title = (iid: string) => {
    const it = items.get(iid);
    return it ? `${it.group ? `${it.group} · ` : ''}${itemTitle(it, cats.get(it.categoryId))}` : '?';
  };
  const sortedItems = [...db.items].sort((a, b) => (cats.get(a.categoryId)?.sort ?? 99) - (cats.get(b.categoryId)?.sort ?? 99) || title(a.id).localeCompare(title(b.id), undefined, { numeric: true }));

  const wb = new ExcelJS.Workbook();
  wb.creator = factory;
  wb.created = new Date();
  wb.title = `${factory} — Stock ${monthName}`;
  wb.calcProperties = { fullCalcOnLoad: true };
  const sheet = (name: string, widths: number[], tab?: string) => new SheetWriter(wb.addWorksheet(name, { properties: { tabColor: tab ? { argb: tab } : undefined, defaultRowHeight: 18 } }), widths);

  const summary = sheet('Summary', [36, 20, 46], GREEN);

  /* ----- Stock statement ----- */
  const open = stockLines(db, addDays(start, -1));
  const close = stockLines(db, end);
  const movesToEnd = { ...db, moves: db.moves.filter((m) => m.date <= end) };
  const stockRows = sortedItems.map((i) => {
    const a = open.get(i.id)!;
    const b = close.get(i.id)!;
    const rate = valueRate(movesToEnd, i).rate;
    return { i, opening: a.balance, inQ: round2(b.in - a.in), outQ: round2(b.out - a.out), ret: round2(b.returned - a.returned), adj: round2(b.adjust - a.adjust), closing: b.balance, rate, low: !!i.minQty && b.balance <= i.minQty };
  });
  const stockValue = stockRows.filter((x) => x.i.active).reduce((s, x) => s + x.closing * x.rate, 0);
  {
    const w = sheet('Stock', [11, 30, 8, 11, 10, 10, 11, 11, 11, 11, 14, 12, 9]);
    w.title(`${factory} — Stock statement`, sub);
    w.table({
      cols: [
        { header: 'Category' }, { header: 'Item' }, { header: 'Unit' },
        { header: 'Opening', kind: 'qty' }, { header: 'IN', kind: 'qty' }, { header: 'OUT', kind: 'qty' }, { header: 'Returned', kind: 'qty' }, { header: 'Adjusted', kind: 'qty' },
        { header: 'Closing', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Value (Rs)', kind: 'money', total: true }, { header: 'Low stock at', kind: 'qty' }, { header: 'Status' },
      ],
      rows: stockRows.map((x) => [
        catName(x.i.id), title(x.i.id), x.i.unit ?? '', x.opening, x.inQ, x.outQ, x.ret, x.adj,
        { f: (r) => `D${r}+E${r}-F${r}-G${r}+H${r}`, v: x.closing },
        x.rate,
        { f: (r) => `I${r}*J${r}`, v: round2(x.closing * x.rate) },
        x.i.minQty || null,
        { f: (r) => `IF(AND(L${r}>0,I${r}<=L${r}),"LOW","OK")`, v: x.low ? 'LOW' : 'OK' },
      ]),
      rowStyle: (k) => (stockRows[k].low ? { red: true } : undefined),
      filter: true,
      freeze: true,
    });
    w.gap();
    w.note('Opening (1st of month) + IN − OUT − Returned ± Adjusted = Closing (end of month).  Value = Closing × latest purchase rate up to month end (an estimate).');
    w.finish(footer);
  }

  /* ----- Stock IN ----- */
  const ins = db.moves.filter((m) => (m.kind === 'IN' || m.kind === 'RETURN') && inMonth(m.date)).sort((a, b) => a.date.localeCompare(b.date));
  {
    const w = sheet('Stock IN', [13, 9, 10, 16, 11, 30, 10, 11, 14, 26]);
    w.title(`${factory} — Stock IN (material received)`, sub);
    w.table({
      cols: [{ header: 'Date', kind: 'date' }, { header: 'Type' }, { header: 'Bill' }, { header: 'Company' }, { header: 'Category' }, { header: 'Item' }, { header: 'Qty', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Amount (Rs)', kind: 'money', total: true }, { header: 'Notes' }],
      rows: ins.map((m) => [m.date, m.kind, m.billNo ?? '', companies.get(m.companyId ?? '')?.name ?? '', catName(m.itemId), title(m.itemId), m.qty, m.rate ?? 0, { f: (r) => `IF(B${r}="RETURN",-1,1)*G${r}*H${r}`, v: m.kind === 'IN' ? moveAmount(m) : -moveAmount(m) }, m.note ?? '']),
      empty: `Nothing received in ${monthName}`,
      filter: true,
      freeze: true,
    });
    w.gap();
    w.note('Amount = Qty × Rate (returns to a company are negative). Each line is also a CREDIT (or DEBIT for returns) in that company’s ledger.');
    w.finish(footer);
  }

  /* ----- Stock OUT ----- */
  const outs = db.moves.filter((m) => m.kind === 'OUT' && inMonth(m.date)).sort((a, b) => a.date.localeCompare(b.date));
  {
    const w = sheet('Stock OUT', [13, 11, 11, 30, 8, 10, 30]);
    w.title(`${factory} — Stock OUT (material issued to machines)`, sub);
    w.table({
      cols: [{ header: 'Date', kind: 'date' }, { header: 'Machine' }, { header: 'Category' }, { header: 'Item' }, { header: 'Unit' }, { header: 'Qty', kind: 'qty' }, { header: 'Notes' }],
      rows: outs.map((m) => [m.date, machines.get(m.machineId ?? '')?.name ?? '', catName(m.itemId), title(m.itemId), items.get(m.itemId)?.unit ?? '', m.qty, m.note ?? '']),
      empty: `Nothing issued in ${monthName}`,
      filter: true,
      freeze: true,
    });
    w.finish(footer);
  }

  /* ----- Machine usage (like the ZARI sheet: one column per machine) ----- */
  {
    const ms = db.machines.filter((m) => m.active || outs.some((o) => o.machineId === m.id));
    const ids = [...new Set(outs.map((o) => o.itemId))].sort((a, b) => catName(a).localeCompare(catName(b)) || title(a).localeCompare(title(b), undefined, { numeric: true }));
    const n = ms.length;
    const w = sheet('Machine Usage', [11, 30, 8, ...ms.map(() => 10), 11]);
    w.title(`${factory} — Machine-wise material usage`, sub);
    w.table({
      cols: [{ header: 'Category' }, { header: 'Item' }, { header: 'Unit' }, ...ms.map((m) => ({ header: m.name, kind: 'qty' as const })), { header: 'Total', kind: 'qty' as const }],
      rows: ids.map((iid) => {
        const per = ms.map((m) => round2(outs.filter((o) => o.itemId === iid && o.machineId === m.id).reduce((s, o) => s + o.qty, 0)));
        return [catName(iid), title(iid), items.get(iid)?.unit ?? '', ...per.map((v) => v || null), { f: (r: number) => `SUM(D${r}:${colLetter(3 + n)}${r})`, v: round2(per.reduce((s, v) => s + v, 0)) }];
      }),
      empty: `No material issued in ${monthName}`,
      filter: true,
      freeze: true,
    });
    w.gap();
    w.note('Quantities are in each item’s own unit, so totals are per item.');
    w.finish(footer);
  }

  /* ----- Companies: opening + purchases − returns/other − payments = payable ----- */
  const before = companyAccounts({ ...db, moves: db.moves.filter((m) => m.date < start), entries: db.entries.filter((e) => e.date < start) });
  const until = companyAccounts({ ...db, moves: db.moves.filter((m) => m.date < next), entries: db.entries.filter((e) => e.date < next) });
  let payable = 0;
  {
    const rows = [...db.companies]
      .map((c) => {
        const a = before.get(c.id)!;
        const b = until.get(c.id)!;
        const credit = round2(b.purchases + b.adjustCredit - a.purchases - a.adjustCredit);
        const pays = round2(b.payments - a.payments);
        const other = round2(b.returns + b.adjustDebit - a.returns - a.adjustDebit);
        return { c, opening: a.balance, credit, other, pays, closing: b.balance };
      })
      .filter((x) => x.opening || x.credit || x.other || x.pays)
      .sort((x, y) => y.closing - x.closing);
    payable = rows.reduce((s, x) => s + Math.max(0, x.closing), 0);
    const w = sheet('Companies', [22, 17, 19, 19, 17, 17]);
    w.title(`${factory} — Company balances`, sub);
    w.table({
      cols: [{ header: 'Company' }, { header: 'Opening (Rs)', kind: 'money', total: true }, { header: 'Purchases / credit (Rs)', kind: 'money', total: true }, { header: 'Returns / other debit (Rs)', kind: 'money', total: true }, { header: 'Payments (Rs)', kind: 'money', total: true }, { header: 'Payable (Rs)', kind: 'money', total: true }],
      rows: rows.map((x) => [x.c.name, x.opening, x.credit, x.other, x.pays, { f: (r) => `B${r}+C${r}-D${r}-E${r}`, v: x.closing }]),
      empty: 'No company activity',
      filter: true,
      freeze: true,
    });
    w.gap();
    w.note('Payable = Opening (balance on the 1st) + Purchases − Returns / other debit − Payments.');
    w.finish(footer);
  }

  /* ----- Company ledger lines of the month ----- */
  {
    type L = { company: string; date: string; bill: string; desc: string; item: string; qty: number | null; rate: number | null; credit: number; debit: number };
    const lines: L[] = [
      ...ins.map((m) => ({ company: companies.get(m.companyId ?? '')?.name ?? '', date: m.date, bill: m.billNo ?? '', desc: m.kind === 'IN' ? 'Material received' : 'RETURN', item: `${catName(m.itemId)} · ${title(m.itemId)}`, qty: m.qty, rate: m.rate ?? 0, credit: m.kind === 'IN' ? moveAmount(m) : 0, debit: m.kind === 'RETURN' ? moveAmount(m) : 0 })),
      ...db.entries.filter((e) => inMonth(e.date)).map((e) => ({ company: companies.get(e.companyId)?.name ?? '', date: e.date, bill: e.reference ?? '', desc: e.kind === 'PAYMENT' ? (e.method || 'PAY').toUpperCase() : `ADJUSTMENT${e.note ? ` — ${e.note}` : ''}`, item: '', qty: null, rate: null, credit: e.side === 'CREDIT' ? e.amount : 0, debit: e.side === 'DEBIT' ? e.amount : 0 })),
    ].sort((a, b) => a.company.localeCompare(b.company) || a.date.localeCompare(b.date));
    const w = sheet('Company Ledger', [16, 13, 11, 22, 30, 9, 11, 14, 14]);
    w.title(`${factory} — Company ledger entries`, sub);
    w.table({
      cols: [{ header: 'Company' }, { header: 'Date', kind: 'date' }, { header: 'Bill / Ref' }, { header: 'Description' }, { header: 'Item / Code' }, { header: 'Qty', kind: 'qty' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Credit (Rs)', kind: 'money', total: true }, { header: 'Debit (Rs)', kind: 'money', total: true }],
      rows: lines.map((l) => [l.company, l.date, l.bill, l.desc, l.item, l.qty, l.rate, l.credit || null, l.debit || null]),
      empty: `No ledger entries in ${monthName}`,
      filter: true,
      freeze: true,
    });
    w.finish(footer);
  }

  /* ----- Rate list (rates effective up to month end) ----- */
  {
    const rates = db.rates
      .filter((r) => r.effectiveDate <= end)
      .sort((a, b) => catName(a.itemId).localeCompare(catName(b.itemId)) || title(a.itemId).localeCompare(title(b.itemId), undefined, { numeric: true }) || a.effectiveDate.localeCompare(b.effectiveDate));
    const w = sheet('Rate List', [11, 30, 16, 8, 14, 12, 26]);
    w.title(`${factory} — Rate list (with history)`, sub);
    w.table({
      cols: [{ header: 'Category' }, { header: 'Item' }, { header: 'Company' }, { header: 'GAZ' }, { header: 'From date', kind: 'date' }, { header: 'Rate (Rs)', kind: 'money' }, { header: 'Notes' }],
      rows: rates.map((r) => [catName(r.itemId), title(r.itemId), companies.get(r.companyId ?? '')?.name ?? 'Any', r.gaz ?? '', r.effectiveDate, r.rate, r.note ?? '']),
      empty: 'No rates',
      filter: true,
      freeze: true,
    });
    w.finish(footer);
  }

  /* ----- Summary (first tab) ----- */
  {
    const w = summary;
    w.title(`${factory} — Stock summary`, sub);
    w.table({
      title: `${monthName} at a glance`,
      cols: [{ header: 'Detail' }, { header: 'Value', kind: 'money' }, { header: 'Note' }],
      rows: [
        ['Stock items', sortedItems.filter((i) => i.active).length, 'Items in use'],
        ['Material received (Rs)', round2(ins.reduce((s, m) => s + (m.kind === 'IN' ? moveAmount(m) : -moveAmount(m)), 0)), `${ins.length} Stock IN / return lines — see Stock IN`],
        ['Material issued (entries)', outs.length, 'See Stock OUT and Machine Usage'],
        ['Stock value at month end (Rs)', round2(stockValue), 'Estimate: closing × latest purchase rate — see Stock'],
        ['Low stock items at month end', stockRows.filter((x) => x.low && x.i.active).length, 'Marked LOW on the Stock tab'],
        ['Paid to companies (Rs)', round2(db.entries.filter((e) => e.kind === 'PAYMENT' && inMonth(e.date)).reduce((s, e) => s + e.amount, 0)), 'See Company Ledger'],
        ['Payable to companies at month end (Rs)', round2(payable), 'See Companies'],
      ],
    });
    w.gap();
    w.table({
      title: 'Category-wise stock at month end',
      cols: [{ header: 'Category' }, { header: 'Value (Rs)', kind: 'money', total: true }, { header: 'Items' }],
      rows: [...db.categories]
        .sort((a, b) => a.sort - b.sort)
        .map((c) => {
          const l = stockRows.filter((x) => x.i.categoryId === c.id && x.i.active);
          return [c.name, round2(l.reduce((s, x) => s + x.closing * x.rate, 0)), `${l.length} items${l.some((x) => x.low) ? ` · ${l.filter((x) => x.low).length} low` : ''}`];
        }),
    });
    if (db.settings.isSample) {
      w.gap();
      w.note('NOTE: this file was made from SAMPLE data, not the factory’s real records.');
    }
    w.finish(footer);
  }

  return wb;
}
