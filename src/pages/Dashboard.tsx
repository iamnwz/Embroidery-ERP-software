import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownToLine, ArrowUpFromLine, Wallet, PackagePlus, SlidersHorizontal, Tags } from 'lucide-react';
import { Box, PageHeader, Sheet } from '../components/ui';
import { motion } from 'framer-motion';
import { CountUp, Stagger, staggerItem } from '../components/ui/motion';
import { CloseMonthReminder, StartNewMonthModal } from '../components/MonthClose';
import { AdjustForm, EntryForm, ItemForm, RateForm, StockInForm, StockOutForm } from '../components/forms';
import { MonthExportButton } from '../components/MonthExport';
import { useStore } from '../store/store';
import { byId, companyAccounts, customerAccounts, isOpenOrder, isOverdue, itemTitle, lowStock, moveAmount, producedByOrder, stockByItem, valueRate } from '../store/selectors';
import { Progress } from '../components/OrderViews';
import { currentMonth, fmtMonth, fmtShort, money, num, today } from '../lib/format';

type Form = 'in' | 'out' | 'pay' | 'item' | 'adj' | 'rate' | 'close' | null;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Overview for the day: what came in, what went out, what is low, who is owed, which orders are due.
 *  Money for the month (expenses, profit) lives on its own pages. */
export default function Dashboard() {
  const db = useStore();
  const nav = useNavigate();
  const [form, setForm] = useState<Form>(null);
  const month = currentMonth();
  const monthName = fmtMonth(month).split(' ')[0];

  const items = useMemo(() => byId(db.items), [db.items]);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const companies = useMemo(() => byId(db.companies), [db.companies]);
  const machines = useMemo(() => byId(db.machines), [db.machines]);
  const stock = useMemo(() => stockByItem(db), [db]);
  const low = useMemo(() => lowStock(db), [db]);
  const acc = useMemo(() => companyAccounts(db), [db]);

  const name = (id: string) => {
    const it = items.get(id);
    return it ? `${cats.get(it.categoryId)?.name ?? ''} · ${it.group ? `${it.group} · ` : ''}${itemTitle(it, cats.get(it.categoryId))}` : '?';
  };
  const byDateDesc = <T extends { date: string }>(l: T[]) => [...l].sort((a, b) => b.date.localeCompare(a.date));
  const ins = byDateDesc(db.moves.filter((m) => m.kind === 'IN'));
  const outs = byDateDesc(db.moves.filter((m) => m.kind === 'OUT'));
  const monthIns = ins.filter((m) => m.date.slice(0, 7) === month);
  const monthOuts = outs.filter((m) => m.date.slice(0, 7) === month);
  const activeItems = db.items.filter((i) => i.active);
  const stockValue = activeItems.reduce((s, i) => s + (stock.get(i.id) || 0) * valueRate(db, i).rate, 0);
  const payables = db.companies.map((c) => ({ id: c.id, name: c.name, bal: acc.get(c.id)?.balance ?? 0 })).filter((x) => x.bal !== 0).sort((a, b) => b.bal - a.bal);
  const totalPayable = payables.reduce((s, x) => s + Math.max(0, x.bal), 0);

  const day = today();
  const produced = producedByOrder(db);
  const customersById = byId(db.customers);
  const dueOrders = db.orders.filter(isOpenOrder).sort((a, b) => (a.deliveryDate ?? '9999').localeCompare(b.deliveryDate ?? '9999')).slice(0, 7);
  const cacc = customerAccounts(db);
  const receivables = db.customers.map((c) => ({ id: c.id, name: c.name, bal: cacc.get(c.id)?.balance ?? 0 })).filter((x) => x.bal !== 0).sort((a, b) => b.bal - a.bal);
  const totalReceivable = receivables.reduce((s, x) => s + Math.max(0, x.bal), 0);

  const entries = (n: number) => `${num(n)} entr${n === 1 ? 'y' : 'ies'}`;
  const figures: { label: string; value: number; fmt: (n: number) => string; to: string; red?: boolean }[] = [
    { label: 'Stock items', value: activeItems.length, fmt: num, to: '/inventory' },
    { label: 'Low stock', value: low.length, fmt: num, to: '/inventory?filter=low', red: low.length > 0 },
    { label: 'Stock value (estimate)', value: Math.round(stockValue), fmt: money, to: '/inventory' },
    { label: 'Payable to companies', value: Math.round(totalPayable), fmt: money, to: '/companies' },
    { label: `Received in ${monthName}`, value: Math.round(monthIns.reduce((s, m) => s + moveAmount(m), 0)), fmt: money, to: '/stock?view=in' },
    { label: `Issued in ${monthName}`, value: monthOuts.length, fmt: entries, to: '/stock?view=out' },
  ];
  const quick: [Form, string, typeof Wallet][] = [
    ['in', 'Stock IN', ArrowDownToLine],
    ['out', 'Stock OUT', ArrowUpFromLine],
    ['pay', 'Pay a company', Wallet],
    ['item', 'Add item', PackagePlus],
    ['rate', 'New rate', Tags],
    ['adj', 'Adjustment / return', SlidersHorizontal],
  ];
  const d = new Date();

  return (
    <div className="stack dash">
      <PageHeader
        title={
          <>
            Dashboard
            <span className="sub">{WEEKDAYS[d.getDay()]}, {d.getDate()} {fmtMonth(month)}</span>
          </>
        }
        actions={<MonthExportButton />}
      />
      {db.settings.isSample && (
        <div className="sample-banner">
          <b>Sample data.</b> The companies, stock entries, orders, customers, staff and expenses shown are made up for trying the software. When you are ready, go to <button className="link-btn" onClick={() => nav('/settings')}>Settings</button> → “Factory reset” to remove all records (the original item list stays, at zero stock), then enter your real opening stock and company balances.
        </div>
      )}

      <CloseMonthReminder onOpen={() => setForm('close')} />

      <div className="quick">
        {quick.map(([id, label, Icon]) => (
          <button key={id} onClick={() => setForm(id)}>
            <span className="qi"><Icon size={17} /></span> {label}
          </button>
        ))}
      </div>

      <Stagger className="figures">
        {figures.map((f) => (
          <motion.button type="button" key={f.label} className="figure" onClick={() => nav(f.to)} variants={staggerItem}>
            <span>{f.label}</span>
            <strong className={f.red ? 'red' : ''}><CountUp value={f.value} format={f.fmt} /></strong>
          </motion.button>
        ))}
      </Stagger>

      <div className="two-col">
        <Box title="Recently received" actions={<button className="box-link" onClick={() => nav('/stock?view=in')}>Stock IN</button>}>
          <Sheet
            rows={ins.slice(0, 6)}
            onRowClick={(m) => nav(`/inventory?item=${m.itemId}`)}
            empty="Nothing received yet"
            cols={[
              { label: 'Date', cell: (m) => <span className="nowrap">{fmtShort(m.date)}</span> },
              { label: 'Item', cell: (m) => name(m.itemId) },
              { label: 'Company', cell: (m) => companies.get(m.companyId ?? '')?.name },
              { label: 'Qty', num: true, cell: (m) => <span className="text-green strong">+{num(m.qty, 2)}</span> },
              { label: 'Amount', num: true, cell: (m) => num(moveAmount(m)) },
            ]}
          />
        </Box>
        <Box title="Recently issued" actions={<button className="box-link" onClick={() => nav('/stock?view=out')}>Stock OUT</button>}>
          <Sheet
            rows={outs.slice(0, 6)}
            onRowClick={(m) => nav(`/inventory?item=${m.itemId}`)}
            empty="Nothing issued yet"
            cols={[
              { label: 'Date', cell: (m) => <span className="nowrap">{fmtShort(m.date)}</span> },
              { label: 'Item', cell: (m) => name(m.itemId) },
              { label: 'Machine', cell: (m) => <span className="strong">{machines.get(m.machineId ?? '')?.name}</span> },
              { label: 'Qty', num: true, cell: (m) => <span className="strong">−{num(m.qty, 2)}</span> },
            ]}
          />
        </Box>

        <Box title={<>Low stock <span className={`count ${low.length ? 'red' : ''}`}>{low.length}</span></>} actions={<button className="box-link" onClick={() => nav('/inventory?filter=low')}>Inventory</button>}>
          <Sheet
            rows={low.slice(0, 7).map((x) => ({ id: x.item.id, ...x }))}
            onRowClick={(r) => nav(`/inventory?item=${r.id}`)}
            empty="All stock is above its alert level"
            cols={[
              { label: 'Item', cell: (r) => name(r.id) },
              { label: 'In stock', num: true, cell: (r) => <span className="text-danger strong">{num(r.qty, 2)}</span> },
              { label: 'Alert at', num: true, cell: (r) => <span className="muted">{num(r.item.minQty ?? 0)}</span> },
            ]}
          />
        </Box>
        <Box title="Payable to companies" actions={<button className="box-link" onClick={() => nav('/companies')}>Companies</button>}>
          <Sheet
            rows={payables.slice(0, 7)}
            onRowClick={(c) => nav(`/companies?open=${c.id}`)}
            empty="Nothing payable"
            cols={[
              { label: 'Company', cell: (c) => <span className="strong">{c.name}</span> },
              { label: 'Payable', num: true, cell: (c) => <span className={c.bal > 0 ? 'text-danger strong' : 'strong'}>{num(c.bal)}</span>, total: () => num(totalPayable) },
            ]}
          />
        </Box>
        <Box title="Orders due" actions={<button className="box-link" onClick={() => nav('/orders')}>Orders</button>}>
          <Sheet
            rows={dueOrders}
            onRowClick={(o) => nav(`/orders?open=${o.id}`)}
            empty="No open orders"
            cols={[
              { label: 'Order', cell: (o) => <span className="strong nowrap">{o.orderNo}</span> },
              { label: 'Customer', cell: (o) => customersById.get(o.customerId)?.name },
              { label: 'Produced', cell: (o) => <Progress done={produced.get(o.id) || 0} total={o.qty} /> },
              { label: 'Delivery', cell: (o) => <span className={`nowrap ${isOverdue(o, day) ? 'text-danger strong' : ''}`}>{o.deliveryDate ? fmtShort(o.deliveryDate) : '—'}</span> },
            ]}
          />
        </Box>
        <Box title="To receive from customers" actions={<button className="box-link" onClick={() => nav('/customers')}>Customers</button>}>
          <Sheet
            rows={receivables.slice(0, 7)}
            onRowClick={(c) => nav(`/customers?open=${c.id}`)}
            empty="Nothing to receive"
            cols={[
              { label: 'Customer', cell: (c) => <span className="strong">{c.name}</span> },
              { label: 'Balance', num: true, cell: (c) => <span className={c.bal > 0 ? 'text-danger strong' : 'strong'}>{num(c.bal)}</span>, total: () => num(totalReceivable) },
            ]}
          />
        </Box>
      </div>

      {form === 'in' && <StockInForm onClose={() => setForm(null)} />}
      {form === 'out' && <StockOutForm onClose={() => setForm(null)} />}
      {form === 'pay' && <EntryForm onClose={() => setForm(null)} />}
      {form === 'item' && <ItemForm onClose={() => setForm(null)} />}
      {form === 'rate' && <RateForm onClose={() => setForm(null)} />}
      {form === 'adj' && <AdjustForm onClose={() => setForm(null)} />}
      {form === 'close' && <StartNewMonthModal onClose={() => setForm(null)} />}
    </div>
  );
}
