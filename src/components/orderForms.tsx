// Forms of the order book: customers, payments received, orders and daily production.
// Same rule as the stock forms: each form saves ONE record and the customer ledger,
// order progress and machine production are worked out from those records.

import { useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus, Printer, X } from 'lucide-react';
import { orderBillHTML, printHTML } from '../lib/statement';
import { getDB } from '../store/store';
import { Calc, Field, FormButtons, Modal, NumInput, Select, Sheet, TextWithList, confirmAction } from './ui';
import { notify } from './ui/toast';
import { MoveButtons } from './forms';
import { useStore } from '../store/store';
import { ORDER_STATUSES, customerAccounts, isOpenOrder, orderBilled, orderTotal, producedByOrder, round2 } from '../store/selectors';
import { GARMENTS, PAYMENT_METHODS } from '../config';
import { fmtShort, money, nextNo, num, today, uid } from '../lib/format';
import { compressImage } from '../lib/files';
import type { Customer, Order, OrderStatus, Production, Receipt } from '../types';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const sortedCustomers = (list: Customer[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

/* ======================= Customer ======================= */
export function CustomerForm({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved?: (id: string) => void }) {
  const db = useStore();
  const [f, setF] = useState({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    city: customer?.city ?? '',
    notes: customer?.notes ?? '',
    openingBalance: (customer?.openingBalance ?? '') as number | '',
    openingDate: customer?.openingDate ?? today(),
  });
  const save = () => {
    if (!f.name.trim()) return notify('Please enter the customer name', 'error');
    if (db.customers.some((c) => c.id !== customer?.id && same(c.name, f.name))) return notify('A customer with this name already exists.', 'error');
    const ob = Number(f.openingBalance) || 0;
    const id = customer?.id ?? uid();
    db.save('customers', {
      id,
      name: f.name.trim(),
      phone: f.phone.trim() || undefined,
      city: f.city.trim() || undefined,
      notes: f.notes.trim() || undefined,
      openingBalance: ob,
      openingDate: ob || customer?.openingDate ? f.openingDate : undefined,
    });
    notify(customer ? 'Customer saved' : 'Customer added');
    onSaved?.(id);
    onClose();
  };
  const del = async () => {
    if (!customer) return;
    if (db.orders.some((o) => o.customerId === customer.id) || db.receipts.some((r) => r.customerId === customer.id)) return notify('This customer has orders or payments, so it cannot be deleted.', 'error');
    if (await confirmAction(`Delete ${customer.name}?`)) {
      db.remove('customers', customer.id);
      onClose();
    }
  };
  return (
    <Modal title={customer ? 'Edit customer' : 'Add customer'} onClose={onClose} width={520} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={customer ? del : undefined} />}>
      <div className="form">
        <Field label="Customer name" wide>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. NOOR BRIDAL" autoFocus={!customer} />
        </Field>
        <Field label="Phone">
          <input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="City">
          <input className="input" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
        </Field>
        <Field label="Opening balance (Rs)" hint="Amount the customer already owed from old records (0 if none)">
          <NumInput value={f.openingBalance} onChange={(v) => setF({ ...f, openingBalance: v })} />
        </Field>
        <Field label="As on date">
          <input className="input" type="date" value={f.openingDate} onChange={(e) => setF({ ...f, openingDate: e.target.value })} />
        </Field>
        <Field label="Notes" wide>
          <input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/* ======================= Payment received / customer adjustment ======================= */
export function ReceiptForm({ receipt, customerId, orderId, kind: kindProp = 'PAYMENT', onClose }: { receipt?: Receipt; customerId?: string; orderId?: string; kind?: 'PAYMENT' | 'ADJUSTMENT'; onClose: () => void }) {
  const db = useStore();
  const accounts = useMemo(() => customerAccounts(db), [db]);
  const kind = receipt?.kind ?? kindProp;
  const [f, setF] = useState({
    customerId: receipt?.customerId ?? customerId ?? (orderId ? db.orders.find((o) => o.id === orderId)?.customerId : undefined) ?? '',
    orderId: receipt?.orderId ?? orderId ?? '',
    date: receipt?.date ?? today(),
    amount: (receipt?.amount ?? '') as number | '',
    side: receipt?.side ?? ('CREDIT' as 'DEBIT' | 'CREDIT'),
    method: receipt?.method ?? 'Cash',
    reference: receipt?.reference ?? '',
    note: receipt?.note ?? '',
  });
  const signed = (side: 'DEBIT' | 'CREDIT', amount: number) => (side === 'DEBIT' ? amount : -amount);
  const bal = f.customerId ? (accounts.get(f.customerId)?.balance ?? 0) - (receipt && receipt.customerId === f.customerId ? signed(receipt.side, receipt.amount) : 0) : 0;
  const after = bal + signed(kind === 'PAYMENT' ? 'CREDIT' : f.side, Number(f.amount) || 0);
  const custOrders = db.orders.filter((o) => o.customerId === f.customerId).sort((a, b) => b.date.localeCompare(a.date));

  const save = () => {
    if (!f.customerId) return notify('Please choose the customer', 'error');
    if (!f.amount || f.amount <= 0) return notify('Please enter the amount', 'error');
    if (kind === 'ADJUSTMENT' && !f.note.trim()) return notify('Please write the reason for the adjustment', 'error');
    db.save('receipts', {
      id: receipt?.id ?? uid(),
      customerId: f.customerId,
      orderId: f.orderId && custOrders.some((o) => o.id === f.orderId) ? f.orderId : undefined,
      date: f.date,
      kind,
      side: kind === 'PAYMENT' ? 'CREDIT' : f.side,
      amount: Number(f.amount),
      method: kind === 'PAYMENT' ? f.method : undefined,
      reference: f.reference.trim() || undefined,
      note: f.note.trim() || undefined,
    });
    notify(kind === 'PAYMENT' ? `Payment of ${money(Number(f.amount))} received` : 'Adjustment saved');
    onClose();
  };
  const del = async () => {
    if (!receipt || !(await confirmAction(`Delete this ${kind === 'PAYMENT' ? 'payment' : 'adjustment'} of ${money(receipt.amount)}? The customer balance will change back.`))) return;
    db.remove('receipts', receipt.id);
    onClose();
  };

  return (
    <Modal title={kind === 'PAYMENT' ? (receipt ? 'Edit payment received' : 'Payment received from customer') : receipt ? 'Edit customer adjustment' : 'Customer adjustment'} onClose={onClose} width={560} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={receipt ? del : undefined} />}>
      <div className="form">
        <Field label="Customer">
          <Select value={f.customerId} onChange={(v) => setF({ ...f, customerId: v, orderId: '' })} placeholder="Choose customer…" options={sortedCustomers(db.customers).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        {kind === 'ADJUSTMENT' && (
          <Field label="Type" wide>
            <div className="inout">
              <button type="button" className={f.side === 'CREDIT' ? 'on-in' : ''} onClick={() => setF({ ...f, side: 'CREDIT' })}>Customer owes less (discount, correction)</button>
              <button type="button" className={f.side === 'DEBIT' ? 'on-out' : ''} onClick={() => setF({ ...f, side: 'DEBIT' })}>Customer owes more (extra charge)</button>
            </div>
          </Field>
        )}
        <Field label="Amount (Rs)">
          <NumInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
        </Field>
        {kind === 'PAYMENT' ? (
          <Field label="Received by">
            <div className="machine-pick">
              {PAYMENT_METHODS.map((m) => (
                <button type="button" key={m} className={`mbtn ${f.method === m ? 'on' : ''}`} onClick={() => setF({ ...f, method: m })}>{m}</button>
              ))}
            </div>
          </Field>
        ) : (
          <div />
        )}
        <Field label="For order (optional)">
          <Select value={f.orderId} onChange={(v) => setF({ ...f, orderId: v })} placeholder="— not for one order —" options={custOrders.map((o) => ({ value: o.id, label: `${o.orderNo} · ${o.design} · ${money(orderBilled(o))}` }))} />
        </Field>
        <Field label="Reference / Transaction ID">
          <input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="optional" />
        </Field>
        <Field label={kind === 'ADJUSTMENT' ? 'Reason (required)' : 'Notes'} wide>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {f.customerId && <Calc items={[['Customer balance', `${money(bal)} → ${money(after)}`, after > 0 ? 'text-danger' : 'text-green']]} />}
      </div>
    </Modal>
  );
}

/* ======================= Order ======================= */
export function OrderForm({ order, customerId, onClose }: { order?: Order; customerId?: string; onClose: () => void }) {
  const db = useStore();
  const accounts = useMemo(() => customerAccounts(db), [db]);
  const produced = useMemo(() => producedByOrder(db), [db]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({
    orderNo: order?.orderNo ?? nextNo('ORD-', db.orders.map((o) => o.orderNo)),
    date: order?.date ?? today(),
    customerId: order?.customerId ?? customerId ?? '',
    design: order?.design ?? '',
    garment: order?.garment ?? '',
    image: order?.image ?? '',
    qty: (order?.qty ?? '') as number | '',
    rate: (order?.rate ?? '') as number | '',
    deliveryDate: order?.deliveryDate ?? '',
    status: order?.status ?? ('Pending' as OrderStatus),
    note: order?.note ?? '',
  });
  const [sub, setSub] = useState<'customer' | 'production' | 'payment' | null>(null);
  const [editProd, setEditProd] = useState<Production | null>(null);

  const total = round2((Number(f.qty) || 0) * (Number(f.rate) || 0));
  const billedNow = f.status === 'Cancelled' ? 0 : total;
  const done = order ? produced.get(order.id) || 0 : 0;
  const bal = f.customerId ? (accounts.get(f.customerId)?.balance ?? 0) - (order && order.customerId === f.customerId ? orderBilled(order) : 0) : 0;
  const prodRows = order ? db.production.filter((p) => p.orderId === order.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const paidRows = order ? db.receipts.filter((r) => r.orderId === order.id && r.kind === 'PAYMENT') : [];
  const paid = paidRows.reduce((s, r) => s + r.amount, 0);
  const designs = [...new Set(db.orders.map((o) => o.design).filter(Boolean))].sort();
  const garments = [...new Set([...GARMENTS, ...db.orders.map((o) => o.garment ?? '').filter(Boolean)])].sort();

  const pickImage = async (file?: File) => {
    if (!file) return;
    try {
      setF((x) => ({ ...x, image: '' }));
      const url = await compressImage(file, 640, 0.72);
      setF((x) => ({ ...x, image: url }));
    } catch {
      notify('Could not read this image', 'error');
    }
  };

  const save = () => {
    if (!f.orderNo.trim()) return notify('Please enter the order number', 'error');
    if (db.orders.some((o) => o.id !== order?.id && same(o.orderNo, f.orderNo))) return notify(`Order number ${f.orderNo} is already used.`, 'error');
    if (!f.customerId) return notify('Please choose the customer', 'error');
    if (!f.design.trim()) return notify('Please enter the design # or name', 'error');
    if (!f.qty || f.qty <= 0) return notify('Please enter the quantity', 'error');
    if (f.rate === '' || f.rate < 0) return notify('Please enter the rate', 'error');
    if (f.deliveryDate && f.deliveryDate < f.date) return notify('Delivery date is before the order date', 'error');
    db.save('orders', {
      id: order?.id ?? uid(),
      orderNo: f.orderNo.trim(),
      date: f.date,
      customerId: f.customerId,
      design: f.design.trim(),
      garment: f.garment.trim() || undefined,
      image: f.image || undefined,
      qty: Number(f.qty),
      rate: Number(f.rate),
      deliveryDate: f.deliveryDate || undefined,
      status: f.status,
      note: f.note.trim() || undefined,
    });
    notify(order ? `Order ${f.orderNo} saved` : `Order ${f.orderNo} saved · ${money(billedNow)} billed to ${db.customers.find((c) => c.id === f.customerId)?.name}`);
    onClose();
  };
  const del = async () => {
    if (!order) return;
    if (prodRows.length) return notify('This order has production entries. Delete them first, or mark the order Cancelled.', 'error');
    if (!(await confirmAction(`Delete order ${order.orderNo}? It will be removed from the customer's ledger.${paidRows.length ? ' Its payments stay in the ledger (not linked to an order any more).' : ''}`))) return;
    for (const r of db.receipts.filter((x) => x.orderId === order.id)) db.save('receipts', { ...r, orderId: undefined });
    db.remove('orders', order.id);
    onClose();
  };

  return (
    <>
      <Modal title={order ? `Order ${order.orderNo}` : 'New order'} onClose={onClose} width={760} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={order ? del : undefined} />}>
        <div className="form">
          <Field label="Order #">
            <input className="input" value={f.orderNo} onChange={(e) => setF({ ...f, orderNo: e.target.value })} />
          </Field>
          <Field label="Order date">
            <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Customer">
            <div className="row-gap">
              <Select value={f.customerId} onChange={(v) => setF({ ...f, customerId: v })} placeholder="Choose customer…" options={sortedCustomers(db.customers).map((c) => ({ value: c.id, label: c.name }))} />
              <button type="button" className="btn" title="Add a new customer" onClick={() => setSub('customer')}><Plus size={15} /></button>
            </div>
          </Field>
          <Field label="Delivery date">
            <input className="input" type="date" value={f.deliveryDate} onChange={(e) => setF({ ...f, deliveryDate: e.target.value })} />
          </Field>
          <Field label="Design # / name">
            <TextWithList listId="order-designs" value={f.design} onChange={(v) => setF({ ...f, design: v })} options={designs} placeholder="e.g. D-101 Rose Jaal" />
          </Field>
          <Field label="Garment type">
            <TextWithList listId="order-garments" value={f.garment} onChange={(v) => setF({ ...f, garment: v })} options={garments} placeholder="e.g. Shirt, Dupatta" />
          </Field>
          <Field label="Quantity (pcs)">
            <NumInput value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
          </Field>
          <Field label="Rate per piece (Rs)">
            <NumInput value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />
          </Field>
          <Field label="Status" wide>
            <div className="machine-pick">
              {ORDER_STATUSES.map((s) => (
                <button type="button" key={s} className={`mbtn ${f.status === s ? 'on' : ''}`} onClick={() => setF({ ...f, status: s })}>{s}</button>
              ))}
            </div>
          </Field>
          <Field label="Reference image">
            <div className="ref-img">
              {f.image ? (
                <>
                  <a href={f.image} target="_blank" rel="noreferrer"><img src={f.image} alt="Design reference" /></a>
                  <button type="button" className="btn btn-ghost" onClick={() => setF({ ...f, image: '' })}><X size={14} /> Remove</button>
                </>
              ) : (
                <button type="button" className="btn" onClick={() => fileRef.current?.click()}><ImagePlus size={15} /> Add picture</button>
              )}
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          </Field>
          <Field label="Notes">
            <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
          <Calc
            items={[
              ['Order total', money(total), 'text-green'],
              ...(order ? ([['Produced', `${num(done)} of ${num(Number(f.qty) || 0)} pcs`, done >= (Number(f.qty) || 0) ? 'text-green' : undefined]] as [string, string, string?][]) : []),
              ...(order && paid ? ([['Paid for this order', money(paid)]] as [string, string][]) : []),
              ...(f.customerId
                ? ([['Customer balance', order && order.customerId === f.customerId && orderBilled(order) === billedNow ? money(bal + billedNow) : `${money(bal)} → ${money(bal + billedNow)}`]] as [string, string][])
                : []),
            ]}
          />
        </div>
        {order && (
          <div style={{ marginTop: 16 }}>
            <div className="toolbar" style={{ marginBottom: 8 }}>
              <h3 className="section-title" style={{ margin: 0 }}>Production of this order</h3>
              <span className="spacer" />
              <button className="btn" onClick={() => printHTML(orderBillHTML(getDB(), order))}><Printer size={15} /> Print bill</button>
              <button className="btn" onClick={() => setSub('payment')}>Payment received</button>
              <button className="btn" onClick={() => setSub('production')}><Plus size={15} /> Add production</button>
            </div>
            <Sheet
              cols={[
                { label: 'Date', cell: (p) => <span className="nowrap">{fmtShort(p.date)}</span> },
                { label: 'Machine', cell: (p) => <span className="strong">{db.machines.find((m) => m.id === p.machineId)?.name}</span> },
                { label: 'Pieces', num: true, cell: (p) => num(p.qty, 2), total: (l) => num(l.reduce((s, p) => s + p.qty, 0), 2) },
                { label: 'Note', cell: (p) => <span className="muted">{p.note}</span> },
              ]}
              rows={prodRows}
              onRowClick={setEditProd}
              empty="No production entered for this order yet."
            />
          </div>
        )}
        <p className="hint-line">The order total (qty × rate) is billed to the customer’s ledger on the order date. Cancelled orders are not billed.</p>
      </Modal>
      {sub === 'customer' && <CustomerForm onClose={() => setSub(null)} onSaved={(id) => setF((x) => ({ ...x, customerId: id }))} />}
      {sub === 'production' && order && <ProductionForm orderId={order.id} onClose={() => setSub(null)} />}
      {sub === 'payment' && order && <ReceiptForm customerId={order.customerId} orderId={order.id} onClose={() => setSub(null)} />}
      {editProd && <ProductionForm entry={editProd} onClose={() => setEditProd(null)} />}
    </>
  );
}

/* ======================= Daily production ======================= */
export function ProductionForm({ entry, orderId, machineId, onClose }: { entry?: Production; orderId?: string; machineId?: string; onClose: () => void }) {
  const db = useStore();
  const produced = useMemo(() => producedByOrder(db), [db]);
  const machines = db.machines.filter((m) => m.active || m.id === entry?.machineId);
  const [f, setF] = useState({
    date: entry?.date ?? today(),
    machineId: entry?.machineId ?? machineId ?? '',
    orderId: entry?.orderId ?? orderId ?? '',
    qty: (entry?.qty ?? '') as number | '',
    note: entry?.note ?? '',
  });
  const [saved, setSaved] = useState(0);
  const customers = useMemo(() => new Map(db.customers.map((c) => [c.id, c.name])), [db.customers]);
  const choices = db.orders
    .filter((o) => isOpenOrder(o) || o.id === f.orderId)
    .sort((a, b) => a.orderNo.localeCompare(b.orderNo, undefined, { numeric: true }));
  const order = db.orders.find((o) => o.id === f.orderId);
  const before = order ? (produced.get(order.id) || 0) - (entry && entry.orderId === order.id ? entry.qty : 0) : 0;
  const after = round2(before + (Number(f.qty) || 0));

  const save = async (next: boolean) => {
    if (!f.machineId) return notify('Please choose the machine', 'error');
    if (!order) return notify('Please choose the order', 'error');
    if (!f.qty || f.qty <= 0) return notify('Please enter the pieces produced', 'error');
    if (after > order.qty && !(await confirmAction(`This makes ${num(after)} pieces for ${order.orderNo}, but only ${num(order.qty)} were ordered. Save anyway?`, 'Save'))) return;
    db.save('production', { id: entry?.id ?? uid(), date: f.date, machineId: f.machineId, orderId: order.id, qty: Number(f.qty), note: f.note.trim() || undefined });
    // first production on a new order moves it to "In Production"
    if (order.status === 'Pending') db.save('orders', { ...order, status: 'In Production' });
    notify(`Production saved: ${num(Number(f.qty))} pcs · ${order.orderNo} on ${db.machines.find((m) => m.id === f.machineId)?.name}${after >= order.qty ? ' · order quantity reached' : ''}`);
    if (next && !entry) {
      setSaved((n) => n + 1);
      setF({ ...f, orderId: '', qty: '', note: '' });
    } else onClose();
  };
  const del = async () => {
    if (!entry || !(await confirmAction(`Delete this production entry of ${num(entry.qty)} pieces?`))) return;
    db.remove('production', entry.id);
    onClose();
  };

  return (
    <Modal title={entry ? 'Edit production' : 'Production — pieces made on a machine'} onClose={onClose} width={640} footer={<MoveButtons onSave={save} onClose={onClose} saved={saved} addNext={!entry} onDelete={entry ? del : undefined} />}>
      <div className="form">
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Notes">
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="optional" />
        </Field>
        <Field label="Machine" wide>
          <div className="machine-pick">
            {machines.map((m) => (
              <button type="button" key={m.id} className={`mbtn ${f.machineId === m.id ? 'on' : ''}`} onClick={() => setF({ ...f, machineId: m.id })}>{m.name}</button>
            ))}
          </div>
        </Field>
        <Field label="Order / design" wide>
          <Select
            value={f.orderId}
            onChange={(v) => setF({ ...f, orderId: v })}
            placeholder={choices.length ? 'Choose order…' : 'No open orders — add an order first'}
            options={choices.map((o) => ({ value: o.id, label: `${o.orderNo} · ${customers.get(o.customerId) ?? ''} · ${o.design}${o.garment ? ` (${o.garment})` : ''} — ${num(produced.get(o.id) || 0)}/${num(o.qty)} pcs` }))}
          />
        </Field>
        <Field label="Pieces produced">
          <NumInput value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        </Field>
        <div />
        {order && (
          <Calc
            items={[
              ['Ordered', `${num(order.qty)} pcs`],
              ['Produced', `${num(before)} → ${num(after)}`, after > order.qty ? 'text-danger' : 'text-green'],
              ['Remaining', `${num(Math.max(0, round2(order.qty - after)))} pcs`],
              ['Order value', money(orderTotal(order))],
            ]}
          />
        )}
      </div>
      <p className="hint-line">“Save & add next” keeps the date and machine for the next order.</p>
    </Modal>
  );
}
