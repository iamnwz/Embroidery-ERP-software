import { useMemo, useState } from 'react';
import { Plus, Wallet, Download } from 'lucide-react';
import { PageHeader, SearchBox, Sheet, type Col } from '../components/ui';
import { CustomerForm, ReceiptForm } from '../components/orderForms';
import { CustomerLedger } from '../components/OrderViews';
import { useStore } from '../store/store';
import { customerAccounts, isOpenOrder } from '../store/selectors';
import { fmtShort, matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Customer } from '../types';

/** Customer accounts — same idea as Companies: orders are billed automatically, payments received reduce the balance. */
export default function CustomersPage() {
  const db = useStore();
  const [q, setQ] = useState('');
  const [ledger, setLedger] = useState<string | null>(null);
  const [form, setForm] = useState<'new' | 'pay' | null>(null);
  useLinkParams(['open'], (p) => setLedger(p.get('open')));
  const acc = useMemo(() => customerAccounts(db), [db]);
  const a = (c: Customer) => acc.get(c.id)!;
  const lastOrder = (c: Customer) => db.orders.filter((o) => o.customerId === c.id).reduce((d, o) => (o.date > d ? o.date : d), '');
  const lastPay = (c: Customer) => db.receipts.filter((r) => r.kind === 'PAYMENT' && r.customerId === c.id).reduce((d, r) => (r.date > d ? r.date : d), '');
  const openOrders = (c: Customer) => db.orders.filter((o) => o.customerId === c.id && isOpenOrder(o)).length;

  const rows = db.customers.filter((c) => matches(q, c.name, c.city, c.phone)).sort((x, y) => a(y).balance - a(x).balance || x.name.localeCompare(y.name));
  const cols: Col<Customer>[] = [
    { label: 'Customer', cell: (c) => <span className="strong">{c.name}</span> },
    { label: 'City', cell: (c) => <span className="muted">{c.city}</span> },
    { label: 'Opening', num: true, cell: (c) => (a(c).opening ? num(a(c).opening) : <span className="muted">—</span>), total: (l) => num(l.reduce((s, c) => s + a(c).opening, 0)) },
    { label: 'Billed', num: true, cell: (c) => num(a(c).billed), total: (l) => num(l.reduce((s, c) => s + a(c).billed, 0)) },
    { label: 'Received', num: true, cell: (c) => num(a(c).received), total: (l) => num(l.reduce((s, c) => s + a(c).received, 0)) },
    { label: 'Balance', num: true, cell: (c) => <span className={a(c).balance > 0 ? 'text-danger strong' : 'strong'}>{num(a(c).balance)}</span>, total: (l) => num(l.reduce((s, c) => s + a(c).balance, 0)) },
    { label: 'Open orders', num: true, cell: (c) => openOrders(c) || <span className="muted">—</span> },
    { label: 'Last order', cell: (c) => <span className="muted nowrap">{lastOrder(c) ? fmtShort(lastOrder(c)) : '—'}</span> },
    { label: 'Last payment', cell: (c) => <span className="muted nowrap">{lastPay(c) ? fmtShort(lastPay(c)) : '—'}</span> },
  ];

  const exportCSV = () =>
    downloadCSV(`customer-balances-${today()}.csv`, ['Customer', 'City', 'Opening', 'Billed', 'Received', 'Discount / other', 'Balance'], rows.map((c) => [c.name, c.city ?? '', a(c).opening, a(c).billed, a(c).received, round(a(c).adjustLess - a(c).adjustMore), a(c).balance]));

  const receivable = rows.reduce((s, c) => s + Math.max(0, a(c).balance), 0);
  const advance = rows.reduce((s, c) => s - Math.min(0, a(c).balance), 0);

  return (
    <>
      <PageHeader
        title="Customers"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn" onClick={() => setForm('new')}><Plus size={16} /> Add customer</button>
            <button className="btn btn-primary" onClick={() => setForm('pay')}><Wallet size={16} /> Payment received</button>
          </>
        }
      />
      <p className="page-intro">Each customer has its own account. Orders are billed automatically; payments received reduce the balance. Click a customer to open the ledger.</p>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search customer…" />
        <span className="summary">
          Total to receive: <b>{money(receivable)}</b>
          {advance > 0 && (
            <>
              {' '}· Advance held: <b className="text-green">{money(advance)}</b>
            </>
          )}
        </span>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={(c) => setLedger(c.id)} empty="No customers yet — click “Add customer”." />
      {ledger && <CustomerLedger customerId={ledger} onClose={() => setLedger(null)} />}
      {form === 'new' && <CustomerForm onClose={() => setForm(null)} />}
      {form === 'pay' && <ReceiptForm onClose={() => setForm(null)} />}
    </>
  );
}

const round = (n: number) => Math.round(n * 100) / 100;
