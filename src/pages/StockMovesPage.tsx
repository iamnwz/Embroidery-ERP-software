import { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Download } from 'lucide-react';
import { Chips, PageHeader, PeriodChips, SearchBox, Select, inPeriod, periodLabel, type Period } from '../components/ui';
import { StockInForm, StockOutForm } from '../components/forms';
import { MovesSheet } from '../components/StockViews';
import { useStore } from '../store/store';
import { byId, itemLabel, itemSearchText, moveAmount, moveDelta } from '../store/selectors';
import { matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Move } from '../types';

type View = 'all' | 'in' | 'out';
const TITLES: Record<View, string> = { all: 'All', in: 'Stock IN', out: 'Stock OUT' };

/** One Stock page: every movement in date order (IN green, OUT red), or only Stock IN / only Stock OUT. */
export default function StockMovesPage() {
  const db = useStore();
  const [view, setView] = useState<View>('all');
  const [period, setPeriod] = useState<Period>('month');
  const [q, setQ] = useState('');
  const [who, setWho] = useState('');
  const [form, setForm] = useState<'in' | 'out' | null>(null);
  const items = useMemo(() => byId(db.items), [db.items]);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const companies = useMemo(() => byId(db.companies), [db.companies]);
  const machines = useMemo(() => byId(db.machines), [db.machines]);
  // links like /stock?view=in&q=3149 (from search and the dashboard)
  useLinkParams(['q', 'view'], (p) => {
    const v = p.get('view');
    if (v === 'in' || v === 'out' || v === 'all') setView(v);
    if (p.get('q')) {
      setQ(p.get('q')!);
      setPeriod('all');
    }
  });
  const changeView = (v: View) => {
    setView(v);
    setWho('');
  };

  const inView = (m: Move) => (view === 'in' ? m.kind === 'IN' || m.kind === 'RETURN' : view === 'out' ? m.kind === 'OUT' : true);
  const rows = db.moves
    .filter(inView)
    .filter((m) => inPeriod(m.date, period))
    .filter((m) => !who || m.companyId === who || m.machineId === who)
    .filter((m) => {
      const it = items.get(m.itemId);
      return matches(q, it ? itemSearchText(it, cats) : '', m.billNo, m.note, companies.get(m.companyId ?? '')?.name, machines.get(m.machineId ?? '')?.name);
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const amount = rows.reduce((s, m) => s + (m.kind === 'IN' ? moveAmount(m) : m.kind === 'RETURN' ? -moveAmount(m) : 0), 0);
  const ins = rows.filter((m) => m.kind === 'IN').length;
  const outs = rows.filter((m) => m.kind === 'OUT').length;
  const count = (v: View) => db.moves.filter((m) => (v === 'in' ? m.kind === 'IN' || m.kind === 'RETURN' : v === 'out' ? m.kind === 'OUT' : true) && inPeriod(m.date, period)).length;

  const exportCSV = () =>
    downloadCSV(
      `stock-${view}-${today()}.csv`,
      ['Date', 'Type', 'Bill', 'Company', 'Item', 'Unit', 'Qty (+in / −out)', 'Rate', 'Amount', 'Machine', 'Notes'],
      rows.map((m) => {
        const it = items.get(m.itemId);
        return [
          m.date,
          m.kind,
          m.billNo ?? '',
          companies.get(m.companyId ?? '')?.name ?? '',
          it ? itemLabel(it, cats) : '',
          it?.unit ?? '',
          moveDelta(m),
          m.rate ?? '',
          m.kind === 'IN' ? moveAmount(m) : m.kind === 'RETURN' ? -moveAmount(m) : '',
          machines.get(m.machineId ?? '')?.name ?? '',
          m.note ?? '',
        ];
      }),
    );

  const whoOptions =
    view === 'in'
      ? [...db.companies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: c.name }))
      : view === 'out'
        ? db.machines.map((m) => ({ value: m.id, label: m.name }))
        : [];

  return (
    <>
      <PageHeader
        title="Stock"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn btn-in" onClick={() => setForm('in')}><ArrowDownToLine size={16} /> Stock IN</button>
            <button className="btn btn-out" onClick={() => setForm('out')}><ArrowUpFromLine size={16} /> Stock OUT</button>
          </>
        }
      />
      <p className="page-intro">
        {view === 'in'
          ? 'Material received from a company. Each entry adds to stock and is credited to that company’s account automatically. Returns to a company are listed here too.'
          : view === 'out'
            ? 'Material issued to a machine. Each entry reduces stock and is added to that machine’s usage. It does not change any company account.'
            : 'Every stock entry in date order — Stock IN in green, Stock OUT in red.'}
      </p>
      <div className="toolbar">
        <Chips options={(['all', 'in', 'out'] as View[]).map((v) => ({ id: v, label: TITLES[v], count: count(v) }))} value={view} onChange={changeView} />
      </div>
      <div className="toolbar">
        <PeriodChips value={period} onChange={setPeriod} withToday />
        <SearchBox value={q} onChange={setQ} placeholder={view === 'out' ? 'Search item, machine…' : 'Search item, company, bill, machine…'} />
        {whoOptions.length > 0 && (
          <div style={{ width: 180 }}>
            <Select value={who} onChange={setWho} placeholder={view === 'in' ? 'All companies' : 'All machines'} options={whoOptions} />
          </div>
        )}
        <span className="summary">
          {periodLabel(period)}: <b>{rows.length}</b> entries
          {view === 'all' && <> · <b className="text-green">{num(ins)} IN</b> · <b className="text-danger">{num(outs)} OUT</b></>}
          {view === 'in' && <> · <b>{money(amount)}</b></>}
        </span>
      </div>
      <MovesSheet moves={rows} show={view} colored={view === 'all'} empty={`No ${view === 'all' ? 'stock entries' : TITLES[view]} in this period`} />
      <p className="hint-line">Click an entry to see or correct it. Corrections update the stock, the company ledger and machine usage automatically.</p>
      {form === 'in' && <StockInForm onClose={() => setForm(null)} />}
      {form === 'out' && <StockOutForm onClose={() => setForm(null)} />}
    </>
  );
}
