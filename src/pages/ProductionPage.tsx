import { useMemo, useState } from 'react';
import { Plus, Download } from 'lucide-react';
import { Chips, PageHeader, PeriodChips, SearchBox, Sheet, inPeriod, periodLabel, type Col, type Period } from '../components/ui';
import { ProductionForm } from '../components/orderForms';
import { useStore } from '../store/store';
import { byId, round2 } from '../store/selectors';
import { fmtShort, matches, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { Production } from '../types';

/** Daily machine-wise production: pieces made for each order on each machine. */
export default function ProductionPage() {
  const db = useStore();
  const [period, setPeriod] = useState<Period>('month');
  const [machine, setMachine] = useState('');
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Production | 'new' | null>(null);
  const orders = useMemo(() => byId(db.orders), [db.orders]);
  const customers = useMemo(() => byId(db.customers), [db.customers]);
  const machinesById = useMemo(() => byId(db.machines), [db.machines]);

  const inP = db.production.filter((p) => inPeriod(p.date, period));
  const machines = db.machines.filter((m) => m.active || inP.some((p) => p.machineId === m.id));
  const rows = inP
    .filter((p) => {
      const o = orders.get(p.orderId);
      return (!machine || p.machineId === machine) && matches(q, o?.orderNo, o?.design, o?.garment, customers.get(o?.customerId ?? '')?.name, machinesById.get(p.machineId)?.name, p.note);
    })
    .sort((a, b) => b.date.localeCompare(a.date) || (machinesById.get(a.machineId)?.name ?? '').localeCompare(machinesById.get(b.machineId)?.name ?? ''));

  const cols: Col<Production>[] = [
    { label: 'Date', cell: (p) => <span className="nowrap">{fmtShort(p.date)}</span> },
    { label: 'Machine', cell: (p) => <span className="strong">{machinesById.get(p.machineId)?.name}</span> },
    { label: 'Order #', cell: (p) => <span className="nowrap">{orders.get(p.orderId)?.orderNo}</span> },
    { label: 'Customer', cell: (p) => customers.get(orders.get(p.orderId)?.customerId ?? '')?.name },
    { label: 'Design', cell: (p) => <span className="strong">{orders.get(p.orderId)?.design}</span> },
    { label: 'Garment', cell: (p) => <span className="muted">{orders.get(p.orderId)?.garment}</span> },
    { label: 'Pieces', num: true, cell: (p) => <span className="strong">{num(p.qty, 2)}</span>, total: (l) => num(l.reduce((s, p) => s + p.qty, 0), 2) },
    { label: 'Note', cell: (p) => <span className="muted">{p.note}</span> },
  ];

  const perMachine = machines
    .map((m) => ({ m, qty: round2(rows.filter((p) => p.machineId === m.id).reduce((s, p) => s + p.qty, 0)) }))
    .filter((x) => x.qty > 0);

  const exportCSV = () =>
    downloadCSV(
      `production-${today()}.csv`,
      ['Date', 'Machine', 'Order #', 'Customer', 'Design', 'Garment', 'Pieces', 'Note'],
      rows.map((p) => {
        const o = orders.get(p.orderId);
        return [p.date, machinesById.get(p.machineId)?.name ?? '', o?.orderNo ?? '', customers.get(o?.customerId ?? '')?.name ?? '', o?.design ?? '', o?.garment ?? '', p.qty, p.note ?? ''];
      }),
    );

  return (
    <>
      <PageHeader
        title="Production"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> Add production</button>
          </>
        }
      />
      <p className="page-intro">Pieces made each day on each machine, for each order. Every entry adds to the order’s “Produced” count.</p>
      <div className="toolbar">
        <Chips options={[{ id: '', label: 'All machines' }, ...machines.map((m) => ({ id: m.id, label: m.name }))]} value={machine} onChange={setMachine} />
      </div>
      <div className="toolbar">
        <PeriodChips value={period} onChange={setPeriod} withToday />
        <SearchBox value={q} onChange={setQ} placeholder="Search order #, design, customer…" />
        <span className="summary">
          {periodLabel(period)}: <b>{num(rows.reduce((s, p) => s + p.qty, 0))}</b> pcs
          {!machine && perMachine.length > 1 && <> · {perMachine.map((x) => `${x.m.name} ${num(x.qty)}`).join(' · ')}</>}
        </span>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={setForm} empty="No production entered in this period." />
      {form && <ProductionForm entry={form === 'new' ? undefined : form} machineId={form === 'new' ? machine || undefined : undefined} onClose={() => setForm(null)} />}
    </>
  );
}
