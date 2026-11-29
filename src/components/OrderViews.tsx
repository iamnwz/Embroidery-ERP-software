import { useMemo, useState } from 'react';
import { ClipboardList, Download, Pencil, Printer, SlidersHorizontal, Wallet } from 'lucide-react';
import { StatementModal } from './StatementModal';
import { Modal, Sheet } from './ui';
import { CustomerForm, OrderForm, ReceiptForm } from './orderForms';
import { useStore } from '../store/store';
import { customerAccounts, customerLedger } from '../store/selectors';
import { fmtShort, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';

/** Customer khata — same layout as the company ledger: summary on top, every entry with a running balance. */
export function CustomerLedger({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const db = useStore();
  const [form, setForm] = useState<'pay' | 'adj' | 'order' | 'edit' | 'print' | null>(null);
  const [edit, setEdit] = useState<{ kind: 'order' | 'receipt'; id: string } | null>(null);
  const customer = db.customers.find((c) => c.id === customerId);
  const acc = useMemo(() => customerAccounts(db).get(customerId), [db, customerId]);
  const rows = useMemo(() => customerLedger(db, customerId), [db, customerId]);
  if (!customer || !acc) return null;

  const exportCSV = () =>
    downloadCSV(
      `customer-ledger-${customer.name}-${today()}.csv`,
      ['Sr', 'Date', 'Order / Ref', 'Description', 'Design', 'Qty', 'Rate', 'Billed', 'Received', 'Balance'],
      rows.map((r, i) => [i + 1, r.date, r.ref, r.description, r.design, r.qty ?? '', r.rate ?? '', r.billed || '', r.received || '', r.balance]),
    );
  const editOrder = edit?.kind === 'order' ? db.orders.find((o) => o.id === edit.id) : undefined;
  const editReceipt = edit?.kind === 'receipt' ? db.receipts.find((r) => r.id === edit.id) : undefined;
  const less = acc.adjustLess - acc.adjustMore;

  return (
    <>
      <Modal
        title={`${customer.name} — account`}
        onClose={onClose}
        width={1040}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setForm('edit')}><Pencil size={14} /> Edit customer</button>
            <button className="btn btn-ghost" onClick={() => setForm('adj')}><SlidersHorizontal size={14} /> Adjustment</button>
            <button className="btn btn-ghost" onClick={exportCSV}><Download size={14} /> Excel</button>
            <button className="btn btn-ghost" onClick={() => setForm('print')}><Printer size={14} /> Print / PDF</button>
            <span className="spacer" />
            <button className="btn" onClick={() => setForm('order')}><ClipboardList size={15} /> New order</button>
            <button className="btn" onClick={() => setForm('pay')}><Wallet size={15} /> Payment received</button>
            <button className="btn btn-primary" onClick={onClose}>Close</button>
          </>
        }
      >
        <div className="calc" style={{ marginBottom: 12 }}>
          <div><span>Opening balance</span><strong>{money(acc.opening)}</strong></div>
          <div><span>Total billed (orders)</span><strong>{money(acc.billed)}</strong></div>
          <div><span>Total received</span><strong>{money(acc.received)}</strong></div>
          {less !== 0 && <div><span>{less > 0 ? 'Discounts / less' : 'Extra charges'}</span><strong>{money(Math.abs(less))}</strong></div>}
          <div><span>Balance to receive</span><strong className={acc.balance > 0 ? 'text-danger' : 'text-green'}>{money(acc.balance)}</strong></div>
        </div>
        <Sheet
          cols={[
            { label: 'Date', cell: (r) => <span className="nowrap">{r.date ? fmtShort(r.date) : '—'}</span> },
            { label: 'Order / Ref', cell: (r) => <span className="nowrap">{r.ref}</span> },
            { label: 'Description', cell: (r) => r.description },
            { label: 'Design', cell: (r) => <span className="strong">{r.design}</span> },
            { label: 'Qty', num: true, cell: (r) => (r.qty !== undefined ? num(r.qty, 2) : '') },
            { label: 'Rate', num: true, cell: (r) => (r.rate !== undefined ? num(r.rate, 2) : '') },
            { label: 'Billed', num: true, cell: (r) => (r.billed ? num(r.billed) : ''), total: (l) => num(l.reduce((s, r) => s + r.billed, 0)) },
            { label: 'Received', num: true, cell: (r) => (r.received ? <span className="text-green">{num(r.received)}</span> : ''), total: (l) => num(l.reduce((s, r) => s + r.received, 0)) },
            { label: 'Balance', num: true, cell: (r) => <span className="strong">{num(r.balance)}</span>, total: (l) => num(l.length ? l[l.length - 1].balance : 0) },
          ]}
          rows={rows}
          onRowClick={(r) => (r.source.kind === 'opening' ? setForm('edit') : setEdit({ kind: r.source.kind, id: r.source.id }))}
          empty="No entries yet — add an order or a payment."
        />
        <p className="hint-line">Balance = previous balance + Billed − Received. Each order is billed on its order date (cancelled orders are not). Click a line to open and correct it.</p>
      </Modal>
      {form === 'pay' && <ReceiptForm customerId={customer.id} onClose={() => setForm(null)} />}
      {form === 'adj' && <ReceiptForm customerId={customer.id} kind="ADJUSTMENT" onClose={() => setForm(null)} />}
      {form === 'order' && <OrderForm customerId={customer.id} onClose={() => setForm(null)} />}
      {form === 'edit' && <CustomerForm customer={customer} onClose={() => setForm(null)} />}
      {form === 'print' && <StatementModal party="customer" id={customer.id} onClose={() => setForm(null)} />}
      {editOrder && <OrderForm order={editOrder} onClose={() => setEdit(null)} />}
      {editReceipt && <ReceiptForm receipt={editReceipt} onClose={() => setEdit(null)} />}
    </>
  );
}

/** "120 / 300" with a thin bar */
export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <span className="prog" title={`${pct}%`}>
      <span className="prog-bar"><span style={{ width: `${pct}%` }} className={pct >= 100 ? 'full' : ''} /></span>
      <span className="prog-txt">{num(done)} / {num(total)}</span>
    </span>
  );
}
