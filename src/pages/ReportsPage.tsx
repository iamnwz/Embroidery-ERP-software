import { useMemo, useState } from 'react';
import { Printer, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { Chips, PageHeader, Sheet } from '../components/ui';
import { YearExportButton } from '../components/YearExport';
import { ItemPicker } from '../components/ItemPicker';
import { useStore } from '../store/store';
import { byId, companyAccounts, exchangeDelta, itemLabel, itemTitle, moveAmount, moveDelta, round2, stockByItem, stockLines, valueRate } from '../store/selectors';
import { addDays, addMonths, currentMonth, fmtDate, fmtMonth, fmtShort, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { DB } from '../types';

type ReportId = 'stock' | 'statement' | 'category' | 'in' | 'out' | 'item' | 'machines' | 'purchases' | 'payments' | 'balances' | 'rates';
type Kind = 'text' | 'num' | 'money' | 'date';
type Cell = string | number | null;
interface Report {
  title: string;
  period: 'month' | 'now' | 'item';
  cols: { label: string; kind?: Kind; total?: boolean }[];
  rows: Cell[][];
  note?: string;
}

export const REPORTS: { id: ReportId; label: string }[] = [
  { id: 'stock', label: 'Current stock' },
  { id: 'statement', label: 'Monthly stock statement' },
  { id: 'category', label: 'Category-wise stock' },
  { id: 'in', label: 'Stock IN history' },
  { id: 'out', label: 'Stock OUT history' },
  { id: 'item', label: 'Item movement' },
  { id: 'machines', label: 'Machine consumption' },
  { id: 'purchases', label: 'Company purchases' },
  { id: 'payments', label: 'Company payments' },
  { id: 'balances', label: 'Company balances' },
  { id: 'rates', label: 'Rate history' },
];

function build(id: ReportId, db: DB, month: string, itemId: string): Report {
  const cats = byId(db.categories);
  const items = byId(db.items);
  const companies = byId(db.companies);
  const machines = byId(db.machines);
  const inMonth = (d: string) => d.slice(0, 7) === month;
  const end = addDays(`${addMonths(month, 1)}-01`, -1);
  const catName = (iid: string) => cats.get(items.get(iid)?.categoryId ?? '')?.name ?? '';
  const title = (iid: string) => {
    const it = items.get(iid);
    return it ? `${it.group ? `${it.group} · ` : ''}${itemTitle(it, cats.get(it.categoryId))}` : '?';
  };
  const sortedItems = [...db.items].sort((a, b) => (cats.get(a.categoryId)?.sort ?? 99) - (cats.get(b.categoryId)?.sort ?? 99) || title(a.id).localeCompare(title(b.id), undefined, { numeric: true }));

  switch (id) {
    case 'stock': {
      const st = stockByItem(db);
      return {
        title: 'Current stock',
        period: 'now',
        cols: [{ label: 'Category' }, { label: 'Item' }, { label: 'Unit' }, { label: 'In stock', kind: 'num' }, { label: 'Low stock at', kind: 'num' }, { label: 'Rate', kind: 'num' }, { label: 'Rate basis' }, { label: 'Value', kind: 'money', total: true }],
        rows: sortedItems.filter((i) => i.active).map((i) => {
          const v = valueRate(db, i);
          return [catName(i.id), title(i.id), i.unit ?? '', st.get(i.id) ?? 0, i.minQty ?? null, v.rate, v.basis, round2((st.get(i.id) ?? 0) * v.rate)];
        }),
        note: 'Value is an estimate: balance × latest purchase rate (or rate-list / opening rate when the item was never bought).',
      };
    }
    case 'statement': {
      const start = stockLines(db, addDays(`${month}-01`, -1));
      const close = stockLines(db, end);
      return {
        title: 'Monthly stock statement',
        period: 'month',
        cols: [{ label: 'Category' }, { label: 'Item' }, { label: 'Unit' }, { label: 'Opening', kind: 'num' }, { label: 'IN', kind: 'num' }, { label: 'OUT', kind: 'num' }, { label: 'Returned', kind: 'num' }, { label: 'Adjusted', kind: 'num' }, { label: 'Exchange ±', kind: 'num' }, { label: 'Closing', kind: 'num' }],
        rows: sortedItems.map((i) => {
          const a = start.get(i.id)!, b = close.get(i.id)!;
          return [catName(i.id), title(i.id), i.unit ?? '', a.balance, round2(b.in - a.in), round2(b.out - a.out), round2(b.returned - a.returned), round2(b.adjust - a.adjust), round2(b.exchange - a.exchange), b.balance];
        }),
        note: 'Opening (1st of month) + IN − OUT − Returned ± Adjusted ± Exchange = Closing (end of month).',
      };
    }
    case 'category': {
      const st = stockByItem(db);
      return {
        title: 'Category-wise stock',
        period: 'now',
        cols: [{ label: 'Category' }, { label: 'Items', kind: 'num', total: true }, { label: 'Low stock items', kind: 'num', total: true }, { label: 'Value (estimate)', kind: 'money', total: true }],
        rows: [...db.categories].sort((a, b) => a.sort - b.sort).map((c) => {
          const list = db.items.filter((i) => i.active && i.categoryId === c.id);
          return [c.name, list.length, list.filter((i) => i.minQty && (st.get(i.id) ?? 0) <= i.minQty).length, round2(list.reduce((s, i) => s + (st.get(i.id) ?? 0) * valueRate(db, i).rate, 0))];
        }),
      };
    }
    case 'in':
      return {
        title: 'Stock IN history',
        period: 'month',
        cols: [{ label: 'Date', kind: 'date' }, { label: 'Type' }, { label: 'Bill' }, { label: 'Company' }, { label: 'Category' }, { label: 'Item' }, { label: 'Qty', kind: 'num' }, { label: 'Rate', kind: 'num' }, { label: 'Amount', kind: 'money', total: true }],
        rows: db.moves
          .filter((m) => (m.kind === 'IN' || m.kind === 'RETURN') && inMonth(m.date))
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((m) => [m.date, m.kind, m.billNo ?? '', companies.get(m.companyId ?? '')?.name ?? '', catName(m.itemId), title(m.itemId), m.kind === 'IN' ? m.qty : -m.qty, m.rate ?? null, m.kind === 'IN' ? moveAmount(m) : -moveAmount(m)]),
      };
    case 'out':
      return {
        title: 'Stock OUT history',
        period: 'month',
        cols: [{ label: 'Date', kind: 'date' }, { label: 'Machine' }, { label: 'Category' }, { label: 'Item' }, { label: 'Qty', kind: 'num' }, { label: 'Unit' }, { label: 'Notes' }],
        rows: db.moves
          .filter((m) => m.kind === 'OUT' && inMonth(m.date))
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((m) => [m.date, machines.get(m.machineId ?? '')?.name ?? '', catName(m.itemId), title(m.itemId), m.qty, items.get(m.itemId)?.unit ?? '', m.note ?? '']),
      };
    case 'item': {
      const it = items.get(itemId);
      if (!it) return { title: 'Item movement', period: 'item', cols: [{ label: 'Choose an item above' }], rows: [] };
      let bal = it.openingQty || 0;
      const rows: Cell[][] = [['', 'OPENING', '', '', it.openingQty || 0, null, bal, it.openingRate ?? null, '']];
      const partners = byId(db.partners);
      const lines = [
        ...db.moves.filter((x) => x.itemId === itemId).map((m) => ({ date: m.date, d: moveDelta(m), type: m.kind as string, who: m.kind === 'OUT' ? machines.get(m.machineId ?? '')?.name ?? '' : companies.get(m.companyId ?? '')?.name ?? '', bill: m.billNo ?? '', rate: m.rate ?? null, note: m.note ?? '' })),
        ...db.exchange.filter((x) => x.itemId === itemId).map((e) => ({ date: e.date, d: exchangeDelta(e), type: e.kind === 'SENT' ? 'EXCHANGE OUT' : 'EXCHANGE IN', who: partners.get(e.partnerId)?.name ?? '', bill: '', rate: e.rate ?? null, note: e.note ?? '' })),
      ].sort((a, b) => a.date.localeCompare(b.date));
      for (const m of lines) {
        bal = round2(bal + m.d);
        rows.push([m.date, m.type, m.who, m.bill, m.d > 0 ? m.d : null, m.d < 0 ? -m.d : null, bal, m.rate, m.note]);
      }
      return {
        title: `Item movement — ${itemLabel(it, cats)}`,
        period: 'item',
        cols: [{ label: 'Date', kind: 'date' }, { label: 'Type' }, { label: 'Company / machine' }, { label: 'Bill' }, { label: 'IN', kind: 'num', total: true }, { label: 'OUT', kind: 'num', total: true }, { label: 'Balance', kind: 'num' }, { label: 'Rate', kind: 'num' }, { label: 'Notes' }],
        rows,
      };
    }
    case 'machines': {
      const outs = db.moves.filter((m) => m.kind === 'OUT' && inMonth(m.date));
      const ms = db.machines.filter((m) => m.active || outs.some((o) => o.machineId === m.id));
      const ids = [...new Set(outs.map((o) => o.itemId))].sort((a, b) => catName(a).localeCompare(catName(b)) || title(a).localeCompare(title(b), undefined, { numeric: true }));
      return {
        title: 'Machine-wise consumption',
        period: 'month',
        cols: [{ label: 'Category' }, { label: 'Item' }, { label: 'Unit' }, ...ms.map((m) => ({ label: m.name, kind: 'num' as Kind })), { label: 'Total', kind: 'num' }],
        rows: ids.map((iid) => {
          const per = ms.map((m) => round2(outs.filter((o) => o.itemId === iid && o.machineId === m.id).reduce((s, o) => s + o.qty, 0)));
          return [catName(iid), title(iid), items.get(iid)?.unit ?? '', ...per.map((v) => v || null), round2(per.reduce((s, v) => s + v, 0))];
        }),
        note: 'Quantities are in each item’s own unit, so they are totalled per item only.',
      };
    }
    case 'purchases':
      return {
        title: 'Company-wise purchases',
        period: 'month',
        cols: [{ label: 'Company' }, { label: 'Date', kind: 'date' }, { label: 'Bill' }, { label: 'Item' }, { label: 'Qty', kind: 'num' }, { label: 'Rate', kind: 'num' }, { label: 'Credit', kind: 'money', total: true }, { label: 'Debit (returns)', kind: 'money', total: true }],
        rows: db.moves
          .filter((m) => (m.kind === 'IN' || m.kind === 'RETURN') && inMonth(m.date))
          .sort((a, b) => (companies.get(a.companyId ?? '')?.name ?? '').localeCompare(companies.get(b.companyId ?? '')?.name ?? '') || a.date.localeCompare(b.date))
          .map((m) => [companies.get(m.companyId ?? '')?.name ?? '', m.date, m.billNo ?? '', `${catName(m.itemId)} · ${title(m.itemId)}`, m.qty, m.rate ?? null, m.kind === 'IN' ? moveAmount(m) : null, m.kind === 'RETURN' ? moveAmount(m) : null]),
      };
    case 'payments':
      return {
        title: 'Company-wise payments',
        period: 'month',
        cols: [{ label: 'Company' }, { label: 'Date', kind: 'date' }, { label: 'Type' }, { label: 'Method' }, { label: 'Reference' }, { label: 'Notes' }, { label: 'Debit', kind: 'money', total: true }, { label: 'Credit', kind: 'money', total: true }],
        rows: db.entries
          .filter((e) => inMonth(e.date))
          .sort((a, b) => (companies.get(a.companyId)?.name ?? '').localeCompare(companies.get(b.companyId)?.name ?? '') || a.date.localeCompare(b.date))
          .map((e) => [companies.get(e.companyId)?.name ?? '', e.date, e.kind === 'PAYMENT' ? 'Payment' : 'Adjustment', e.method ?? '', e.reference ?? '', e.note ?? '', e.side === 'DEBIT' ? e.amount : null, e.side === 'CREDIT' ? e.amount : null]),
      };
    case 'balances': {
      const acc = companyAccounts(db);
      return {
        title: 'Company outstanding balances',
        period: 'now',
        cols: [{ label: 'Company' }, { label: 'Opening', kind: 'money', total: true }, { label: 'Purchases (credit)', kind: 'money', total: true }, { label: 'Payments (debit)', kind: 'money', total: true }, { label: 'Returns / other debit', kind: 'money', total: true }, { label: 'Payable', kind: 'money', total: true }],
        rows: [...db.companies]
          .sort((a, b) => (acc.get(b.id)?.balance ?? 0) - (acc.get(a.id)?.balance ?? 0))
          .map((c) => {
            const a = acc.get(c.id)!;
            return [c.name, a.opening, round2(a.purchases + a.adjustCredit), a.payments, round2(a.returns + a.adjustDebit), a.balance];
          }),
        note: 'Payable = Opening + Purchases − Payments − Returns/other debit.',
      };
    }
    case 'rates':
      return {
        title: 'Rate history',
        period: 'now',
        cols: [{ label: 'Category' }, { label: 'Item' }, { label: 'Company' }, { label: 'GAZ' }, { label: 'Effective date', kind: 'date' }, { label: 'Rate', kind: 'num' }, { label: 'Notes' }],
        rows: [...db.rates]
          .sort((a, b) => catName(a.itemId).localeCompare(catName(b.itemId)) || title(a.itemId).localeCompare(title(b.itemId), undefined, { numeric: true }) || (companies.get(a.companyId ?? '')?.name ?? '').localeCompare(companies.get(b.companyId ?? '')?.name ?? '') || a.effectiveDate.localeCompare(b.effectiveDate))
          .map((r) => [catName(r.itemId), title(r.itemId), companies.get(r.companyId ?? '')?.name ?? 'Any', r.gaz ?? '', r.effectiveDate, r.rate, r.note ?? '']),
      };
  }
}

export default function ReportsPage() {
  const db = useStore();
  const [id, setId] = useState<ReportId>('stock');
  const [month, setMonth] = useState(currentMonth());
  const [itemId, setItemId] = useState('');
  useLinkParams(['r'], (p) => REPORTS.some((x) => x.id === p.get('r')) && setId(p.get('r') as ReportId));
  const r = useMemo(() => build(id, db, month, itemId), [id, db, month, itemId]);
  const stock = useMemo(() => stockByItem(db), [db]);

  const show = (v: Cell, k?: Kind) => (v === null || v === '' ? '' : k === 'num' || k === 'money' ? <span className={(v as number) < 0 ? 'text-danger' : ''}>{num(v as number, k === 'money' ? 0 : 2)}</span> : k === 'date' ? <span className="nowrap">{fmtShort(String(v))}</span> : v);
  const rows = r.rows.map((cells, i) => ({ id: String(i), cells }));
  const periodText = r.period === 'month' ? fmtMonth(month) : r.period === 'now' ? `as of ${fmtDate(today())}` : 'all dates';

  return (
    <>
      <PageHeader
        title="Reports"
        actions={
          <>
            <button className="btn" onClick={() => window.print()}><Printer size={16} /> Print</button>
            <button className="btn" onClick={() => downloadCSV(`${id}-${r.period === 'month' ? month : today()}.csv`, r.cols.map((c) => c.label), r.rows.map((row) => row.map((v) => v ?? '')))}><Download size={16} /> This report</button>
            <YearExportButton primary label="Yearly Excel" />
          </>
        }
      />
      <div className="toolbar tabs-line">
        <Chips options={REPORTS} value={id} onChange={setId} />
      </div>
      <div className="toolbar">
        {r.period === 'month' && (
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={18} /></button>
            <strong style={{ minWidth: 130, textAlign: 'center' }}>{fmtMonth(month)}</strong>
            <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight size={18} /></button>
          </div>
        )}
        {r.period === 'now' && <strong>As of {fmtDate(today())}</strong>}
        {r.period === 'item' && (
          <div style={{ width: 520, maxWidth: '100%' }} className="no-print">
            <ItemPicker items={db.items} categories={db.categories} stock={stock} value={itemId} onChange={setItemId} />
          </div>
        )}
      </div>
      <h2 className="section-title" style={{ fontSize: 16 }}>
        {db.settings.factoryName} — {r.title} — {periodText}
      </h2>
      <Sheet
        cols={r.cols.map((c, j) => ({
          label: c.label,
          num: c.kind === 'num' || c.kind === 'money',
          cell: (row: { cells: Cell[] }) => show(row.cells[j], c.kind),
          total: c.total ? (l: { cells: Cell[] }[]) => show(round2(l.reduce((s, x) => s + (Number(x.cells[j]) || 0), 0)), c.kind) : undefined,
        }))}
        rows={rows}
        empty={r.period === 'item' && !itemId ? 'Choose an item to see its movements' : 'Nothing to show'}
      />
      {r.note && <p className="hint-line">{r.note}</p>}
    </>
  );
}
