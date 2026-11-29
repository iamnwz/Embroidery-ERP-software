import { useMemo, useState } from 'react';
import { Plus, Download, Factory } from 'lucide-react';
import { Badge, Chips, PageHeader, SearchBox, Sheet, type Col } from '../components/ui';
import { OrderForm, ProductionForm } from '../components/orderForms';
import { Progress } from '../components/OrderViews';
import { useStore } from '../store/store';
import { ORDER_STATUSES, byId, isOpenOrder, isOverdue, orderTotal, producedByOrder } from '../store/selectors';
import { fmtShort, matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Order, OrderStatus } from '../types';

type Filter = 'OPEN' | 'ALL' | OrderStatus;

/** Order book: every customer order with its produced-vs-ordered progress. */
export default function OrdersPage() {
  const db = useStore();
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Order | 'new' | null>(null);
  const [prod, setProd] = useState(false);
  useLinkParams(['open', 'q'], (p) => {
    const o = db.orders.find((x) => x.id === p.get('open'));
    if (o) setOpen(o);
    if (p.get('q')) {
      setQ(p.get('q')!);
      setFilter('ALL');
    }
  });
  const customers = useMemo(() => byId(db.customers), [db.customers]);
  const produced = useMemo(() => producedByOrder(db), [db]);
  const day = today();

  const inFilter = (o: Order, f: Filter) => (f === 'ALL' ? true : f === 'OPEN' ? isOpenOrder(o) : o.status === f);
  const rows = db.orders
    .filter((o) => inFilter(o, filter) && matches(q, o.orderNo, customers.get(o.customerId)?.name, o.design, o.garment, o.status, o.note))
    .sort((a, b) => b.date.localeCompare(a.date) || b.orderNo.localeCompare(a.orderNo, undefined, { numeric: true }));

  const cols: Col<Order>[] = [
    { label: 'Order #', cell: (o) => <span className="strong nowrap">{o.orderNo}</span> },
    { label: 'Date', cell: (o) => <span className="nowrap">{fmtShort(o.date)}</span> },
    { label: 'Customer', cell: (o) => customers.get(o.customerId)?.name ?? '?' },
    { label: 'Design / garment', cell: (o) => <span className="stack-cell"><span className="strong nowrap">{o.design}</span>{o.garment && <span className="muted small nowrap">{o.garment}</span>}</span> },
    ...(rows.some((o) => o.image) ? [{ label: 'Pic', cell: (o: Order) => (o.image ? <img className="thumb" src={o.image} alt="" /> : '') }] : []),
    { label: 'Qty', num: true, cell: (o) => num(o.qty), total: (l) => num(l.reduce((s, o) => s + o.qty, 0)) },
    { label: 'Produced', cell: (o) => <Progress done={produced.get(o.id) || 0} total={o.qty} /> },
    { label: 'Rate', num: true, cell: (o) => num(o.rate, 2) },
    { label: 'Total', num: true, cell: (o) => <span className={o.status === 'Cancelled' ? 'muted' : 'strong'}>{num(orderTotal(o))}</span>, total: (l) => num(l.reduce((s, o) => s + (o.status === 'Cancelled' ? 0 : orderTotal(o)), 0)) },
    { label: 'Delivery', cell: (o) => <span className={`nowrap ${isOverdue(o, day) ? 'text-danger strong' : ''}`} title={isOverdue(o, day) ? 'Overdue' : undefined}>{o.deliveryDate ? fmtShort(o.deliveryDate) : '—'}{isOverdue(o, day) ? ' !' : ''}</span> },
    { label: 'Status', cell: (o) => <Badge>{o.status}</Badge> },
  ];

  const count = (f: Filter) => db.orders.filter((o) => inFilter(o, f)).length;
  const openOrders = db.orders.filter(isOpenOrder);
  const piecesLeft = openOrders.reduce((s, o) => s + Math.max(0, o.qty - (produced.get(o.id) || 0)), 0);
  const overdue = openOrders.filter((o) => isOverdue(o, day)).length;

  const exportCSV = () =>
    downloadCSV(
      `orders-${day}.csv`,
      ['Order #', 'Date', 'Customer', 'Design', 'Garment', 'Qty', 'Produced', 'Rate', 'Total', 'Delivery date', 'Status', 'Notes'],
      rows.map((o) => [o.orderNo, o.date, customers.get(o.customerId)?.name ?? '', o.design, o.garment ?? '', o.qty, produced.get(o.id) || 0, o.rate, orderTotal(o), o.deliveryDate ?? '', o.status, o.note ?? '']),
    );

  return (
    <>
      <PageHeader
        title="Orders"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn" onClick={() => setProd(true)}><Factory size={16} /> Add production</button>
            <button className="btn btn-primary" onClick={() => setOpen('new')}><Plus size={16} /> New order</button>
          </>
        }
      />
      <p className="page-intro">Customer orders. “Produced” is added up automatically from the daily production entries. Click an order to change it, add production or record a payment.</p>
      <div className="toolbar">
        <Chips
          options={[{ id: 'OPEN' as Filter, label: 'Open', count: count('OPEN') }, ...ORDER_STATUSES.map((s) => ({ id: s as Filter, label: s, count: count(s) })), { id: 'ALL' as Filter, label: 'All', count: count('ALL') }]}
          value={filter}
          onChange={setFilter}
        />
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search order #, customer, design…" />
        <span className="summary">
          Open orders: <b>{openOrders.length}</b> · Pieces still to make: <b>{num(piecesLeft)}</b>
          {overdue > 0 && <> · <b className="text-danger">{overdue} overdue</b></>}
          {' '}· Open order value: <b>{money(openOrders.reduce((s, o) => s + orderTotal(o), 0))}</b>
        </span>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={setOpen} empty={db.orders.length ? 'No orders match.' : 'No orders yet — click “New order”.'} />
      {open && <OrderForm order={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
      {prod && <ProductionForm onClose={() => setProd(false)} />}
    </>
  );
}
