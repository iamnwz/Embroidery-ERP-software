// Business rules of the stock app. Run with: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { useStore } from '../src/store/store';
import { attendanceId, costBook, employeeMonth, monthProfit, outCosts, stitchId, companyAccounts, companyLedger, customerAccounts, customerLedger, isOverdue, orderBilled, producedByOrder, lowStock, machineUsage, moveAmount, stockAfter, stockByItem, stockLines, rateLines, suggestRate } from '../src/store/selectors';
import { buildSeed } from '../src/data/seed';
import { applyFactoryReset, applyRollover, closableMonths, factoryResetPayload, planRollover, rolloverPayload } from '../src/lib/monthClose';
import { getDB as getDBFromStore } from '../src/store/store';
import { CATALOG_CATEGORIES, catalogItems } from '../src/data/catalog';
import { statementData, statementHTML } from '../src/lib/statement';
import { TABLES, fromRow, toRow } from '../src/store/dbSchema';
import { flush, hydrate, startSync, stopSync } from '../src/store/cloud';
import { live, ops } from './fakeSupabase';
import { partnerAccount, partnerKhata } from '../src/store/exchange';
import type { DB, Move, Order } from '../src/types';

const s = () => useStore.getState();
const stock = (id = 'seq301') => stockByItem(s()).get(id);
const bal = (id = 'arshad') => companyAccounts(s()).get(id)!.balance;

/** A small, known starting point (not the sample data) */
function fixture(): DB {
  return {
    settings: { factoryName: 'Test', isSample: false },
    categories: [{ id: 'seq', name: 'SEQ', fields: ['size', 'type', 'code'], groups: [], sort: 1 }],
    companies: [
      { id: 'arshad', name: 'ARSHAD', openingBalance: 0 },
      { id: 'candle', name: 'CANDLE', openingBalance: 0 },
    ],
    machines: [
      { id: 'm1', name: '1ST', active: true },
      { id: 'm2', name: '2ND', active: true },
    ],
    items: [{ id: 'seq301', categoryId: 'seq', size: '3MM', type: 'PLANE', code: '301', openingQty: 0, active: true, minQty: 20 }],
    rates: [],
    moves: [],
    entries: [],
    customers: [{ id: 'noor', name: 'NOOR BRIDAL', openingBalance: 0 }],
    orders: [],
    production: [],
    receipts: [],
    employees: [{ id: 'haris', name: 'HARIS', machineId: 'm1', shift: 'DAY', active: true }],
    stitches: [],
    attendance: [],
    advances: [],
    payroll: [],
    expenses: [],
    closings: [],
    archives: [],
    partners: [],
    exchange: [],
  };
}
const ORDER = (over: Partial<Order> = {}): Order => ({ id: 'o1', orderNo: 'ORD-1001', date: '2026-11-10', customerId: 'noor', design: 'D-101', garment: 'Shirt', qty: 300, rate: 180, deliveryDate: '2026-11-25', status: 'Pending', ...over });
const cbal = (id = 'noor') => customerAccounts(s()).get(id)!.balance;
const IN = (over: Partial<Move> = {}): Move => ({ id: 'in1', date: '2026-11-10', kind: 'IN', itemId: 'seq301', qty: 100, companyId: 'arshad', billNo: '3101', rate: 55, ...over });

beforeEach(() => {
  stopSync();
  useStore.setState({ ...fixture() });
});

test('Stock IN: stock goes up, company ledger gets a CREDIT, payable goes up', () => {
  s().save('moves', IN());
  assert.equal(stock(), 100);
  assert.equal(bal(), 5500);
  const led = companyLedger(s(), 'arshad');
  assert.equal(led.length, 1);
  assert.deepEqual([led[0].bill, led[0].qty, led[0].rate, led[0].credit, led[0].debit, led[0].balance], ['3101', 100, 55, 5500, 0, 5500]);
  assert.equal(led[0].size, '3MM');
  assert.deepEqual(led[0].source, { kind: 'move', id: 'in1' }); // linked back to the stock entry
  assert.equal(bal('candle'), 0); // other companies untouched
});

test('Stock OUT: stock goes down, machine usage recorded, company ledger unchanged', () => {
  s().save('moves', IN());
  s().save('moves', { id: 'out1', date: '2026-11-11', kind: 'OUT', itemId: 'seq301', qty: 15, machineId: 'm2' });
  assert.equal(stock(), 85);
  assert.equal(machineUsage(s()).get('seq301')!.get('m2'), 15);
  assert.equal(machineUsage(s()).get('seq301')!.get('m1'), undefined);
  assert.equal(bal(), 5500);
  assert.equal(companyLedger(s(), 'arshad').length, 1);
  // more than available would go negative — the form blocks this using stockAfter
  assert.equal(stockAfter(s(), 'seq301', { id: 'x', date: '2026-11-12', kind: 'OUT', itemId: 'seq301', qty: 90, machineId: 'm1' }), -5);
});

test('Payment: DEBIT in the ledger, balance goes down, stock unchanged', () => {
  s().save('moves', IN());
  s().save('entries', { id: 'p1', companyId: 'arshad', date: '2026-11-12', kind: 'PAYMENT', side: 'DEBIT', amount: 2000, method: 'Online', reference: 'TID 1' });
  assert.equal(bal(), 3500);
  assert.equal(stock(), 100);
  const led = companyLedger(s(), 'arshad');
  assert.deepEqual(led.map((r) => [r.credit, r.debit, r.balance]), [[5500, 0, 5500], [0, 2000, 3500]]);
  assert.match(led[1].description, /ONLINE/);
});

test('Running balance: Previous + Credit − Debit, in date order', () => {
  s().save('companies', { id: 'arshad', name: 'ARSHAD', openingBalance: 1000, openingDate: '2026-10-01' });
  s().save('moves', IN({ id: 'a', date: '2026-11-05', qty: 10, rate: 50 })); // 500
  s().save('entries', { id: 'p', companyId: 'arshad', date: '2026-11-03', kind: 'PAYMENT', side: 'DEBIT', amount: 300, method: 'Cash' });
  s().save('moves', IN({ id: 'b', date: '2026-11-08', qty: 4, rate: 25 })); // 100
  const led = companyLedger(s(), 'arshad');
  assert.deepEqual(led.map((r) => r.description.split(' ')[0]), ['Opening', 'CASH', 'SEQ', 'SEQ']);
  assert.deepEqual(led.map((r) => r.balance), [1000, 700, 1200, 1300]);
  assert.equal(bal(), 1300);
  for (let i = 1; i < led.length; i++) assert.equal(led[i].balance, led[i - 1].balance + led[i].credit - led[i].debit);
});

test('Opening stock and opening balance are included', () => {
  s().save('items', { ...s().items[0], openingQty: 40, openingRate: 50 });
  s().save('companies', { id: 'candle', name: 'CANDLE', openingBalance: 12000, openingDate: '2026-11-01' });
  assert.equal(stock(), 40);
  assert.equal(bal('candle'), 12000);
  s().save('moves', IN({ companyId: 'candle', qty: 10 }));
  assert.equal(stock(), 50);
  assert.equal(bal('candle'), 12550);
  const l = stockLines(s()).get('seq301')!;
  assert.equal(l.opening + l.in - l.out - l.returned + l.adjust, l.balance);
});

test('Rate history: latest applicable rate is suggested; old purchases keep their rate', () => {
  s().save('rates', { id: 'r1', itemId: 'seq301', companyId: 'arshad', rate: 50, effectiveDate: '2026-07-30' });
  s().save('rates', { id: 'r2', itemId: 'seq301', companyId: 'arshad', rate: 52, effectiveDate: '2026-09-15' });
  s().save('rates', { id: 'r3', itemId: 'seq301', companyId: 'arshad', rate: 55, effectiveDate: '2026-11-01' });
  assert.equal(suggestRate(s(), 'seq301', 'arshad', '2026-10-01')!.rate, 52);
  assert.equal(suggestRate(s(), 'seq301', 'arshad', '2026-11-26')!.rate, 55);
  // purchase saved at 55
  s().save('moves', IN({ rate: 55 }));
  // later the rate goes up
  s().save('rates', { id: 'r4', itemId: 'seq301', companyId: 'arshad', rate: 60, effectiveDate: '2026-11-20' });
  assert.equal(suggestRate(s(), 'seq301', 'arshad', '2026-11-26')!.rate, 60);
  assert.equal(suggestRate(s(), 'seq301', 'arshad', '2026-11-15')!.rate, 55); // a back-dated entry still gets the old rate
  assert.equal(s().moves[0].rate, 55); // the old purchase is unchanged
  assert.equal(bal(), 5500);
  // another company with no rate on the list falls back to the last purchase
  assert.match(suggestRate(s(), 'seq301', 'candle', '2026-11-26')!.source, /Last purchase/);
  // an "any company" rate beats a fallback
  s().save('rates', { id: 'r5', itemId: 'seq301', rate: 58, effectiveDate: '2026-11-01' });
  assert.equal(suggestRate(s(), 'seq301', 'candle', '2026-11-26')!.rate, 58);
});

test('Rate list: one line per item + company showing the current rate; new rates go to history', () => {
  const R = (id: string, rate: number, effectiveDate: string, companyId = 'arshad') => s().save('rates', { id, itemId: 'seq301', companyId, rate, effectiveDate });
  R('r1', 52, '2026-07-30');
  R('r2', 54, '2026-09-15');
  R('r3', 56, '2026-11-01');
  R('c1', 55, '2026-11-01', 'candle');
  let lines = rateLines(s(), '2026-11-27');
  assert.equal(lines.length, 2); // ARSHAD and CANDLE — no extra line per date
  const arshad = () => lines.find((l) => l.companyId === 'arshad')!;
  assert.equal(arshad().current.rate, 56);
  assert.deepEqual(arshad().history.map((r) => r.rate), [56, 54, 52]);
  // a new rate updates the same line and keeps the old ones
  R('r4', 58, '2026-11-27');
  lines = rateLines(s(), '2026-11-27');
  assert.equal(lines.length, 2);
  assert.equal(arshad().current.rate, 58);
  assert.deepEqual(arshad().history.map((r) => r.rate), [58, 56, 54, 52]);
  // a rate dated in the future is not current yet; it shows as "next"
  R('r5', 60, '2026-12-05');
  lines = rateLines(s(), '2026-11-27');
  assert.equal(arshad().current.rate, 58);
  assert.equal(arshad().next?.rate, 60);
  assert.equal(suggestRate(s(), 'seq301', 'arshad', '2026-11-27')!.rate, 58); // Stock IN today uses the same current rate
});

test('Stock IN at an overridden bill rate: the actual rate is saved, the rate list is not changed', () => {
  s().save('rates', { id: 'r1', itemId: 'seq301', companyId: 'arshad', rate: 56, effectiveDate: '2026-11-01' });
  assert.equal(suggestRate(s(), 'seq301', 'arshad', '2026-11-27')!.rate, 56); // shown as current rate
  s().save('moves', IN({ date: '2026-11-27', rate: 55 })); // the bill says 55
  assert.equal(stock(), 100);
  assert.equal(bal(), 5500); // 100 × 55, not 100 × 56
  const row = companyLedger(s(), 'arshad').find((r) => r.source.kind === 'move')!;
  assert.equal(row.rate, 55);
  assert.equal(row.credit, 5500);
  assert.equal(rateLines(s(), '2026-11-27')[0].current.rate, 56);
});

test('Editing a Stock IN updates stock and ledger together; deleting removes both', () => {
  s().save('moves', IN());
  s().save('moves', { id: 'out1', date: '2026-11-11', kind: 'OUT', itemId: 'seq301', qty: 15, machineId: 'm2' });
  s().save('moves', IN({ qty: 80 })); // correction 100 → 80
  assert.equal(stock(), 65);
  assert.equal(bal(), 4400);
  assert.equal(companyLedger(s(), 'arshad').at(-1)!.balance, 4400);
  // a correction that would leave less than was already issued is caught
  assert.equal(stockAfter(s(), 'seq301', IN({ qty: 10 })), -5);
  // changing the company moves the credit to the other company
  s().save('moves', IN({ qty: 80, companyId: 'candle' }));
  assert.equal(bal(), 0);
  assert.equal(bal('candle'), 4400);
  // deleting the purchase (allowed check first) removes stock and credit
  assert.equal(stockAfter(s(), 'seq301', undefined, 'in1'), -15); // blocked while OUT exists
  s().remove('moves', 'out1');
  s().remove('moves', 'in1');
  assert.equal(stock(), 0);
  assert.equal(bal('candle'), 0);
  assert.equal(companyLedger(s(), 'candle').length, 0);
});

test('Return to company and stock correction are explicit', () => {
  s().save('moves', IN());
  s().save('moves', { id: 'ret', date: '2026-11-12', kind: 'RETURN', itemId: 'seq301', qty: 5, companyId: 'arshad', rate: 55 });
  assert.equal(stock(), 95);
  assert.equal(bal(), 5500 - 275);
  assert.equal(companyLedger(s(), 'arshad').at(-1)!.debit, 275);
  s().save('moves', { id: 'adj', date: '2026-11-13', kind: 'ADJ', itemId: 'seq301', qty: -2, note: 'EMPTY' });
  assert.equal(stock(), 93);
  assert.equal(bal(), 5225); // no money effect
  s().save('entries', { id: 'a1', companyId: 'arshad', date: '2026-11-14', kind: 'ADJUSTMENT', side: 'DEBIT', amount: 225, note: 'discount' });
  assert.equal(bal(), 5000);
  assert.equal(stock(), 93);
});

test('Low stock uses the alert level', () => {
  s().save('moves', IN({ qty: 20 }));
  assert.equal(lowStock(s()).length, 1);
  s().save('moves', IN({ qty: 21 }));
  assert.equal(lowStock(s()).length, 0);
});

test('Sample data is consistent: never negative, OUT has a machine, IN has company + rate, ledger = account', () => {
  const db = buildSeed();
  for (const it of db.items) {
    let b = it.openingQty;
    for (const m of [...db.moves].filter((x) => x.itemId === it.id).sort((a, c) => a.date.localeCompare(c.date))) {
      b += m.kind === 'IN' || m.kind === 'ADJ' ? m.qty : -m.qty;
      assert.ok(b >= -1e-9, `${it.id} goes negative`);
    }
  }
  for (const m of db.moves) {
    if (m.kind === 'OUT') assert.ok(m.machineId, 'OUT without machine');
    if (m.kind === 'IN') assert.ok(m.companyId && m.rate !== undefined, 'IN without company/rate');
  }
  const acc = companyAccounts(db);
  for (const c of db.companies) {
    const led = companyLedger(db, c.id);
    assert.equal(led.length ? led.at(-1)!.balance : 0, acc.get(c.id)!.balance, c.name);
    const credits = db.moves.filter((m) => m.kind === 'IN' && m.companyId === c.id).reduce((x, m) => x + moveAmount(m), 0);
    assert.equal(acc.get(c.id)!.purchases, credits, `${c.name} counted once`);
  }
});

test('Database mapping keeps every field (group, kind, companyId aliases)', () => {
  const db = buildSeed();
  for (const def of TABLES) {
    for (const rec of db[def.key] as unknown as Record<string, unknown>[]) {
      const back = fromRow<Record<string, unknown>>(def, toRow(def, rec));
      const clean = (o: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))));
      assert.equal(clean(back), clean(rec), `${def.table} ${rec.id}`);
    }
  }
  const row = toRow(TABLES.find((t) => t.key === 'moves')!, { id: 'x', kind: 'OUT', itemId: 'i', qty: 1, machineId: 'm1', date: '2026-01-01' });
  assert.equal(row.type, 'OUT');
  assert.equal(row.company_id, null);
});

test('Save engine: one Stock IN = one database row; parents first; nothing sent on load', async () => {
  ops.length = 0;
  hydrate(fixture());
  startSync();
  assert.equal(ops.length, 0);
  s().save('companies', { id: 'newco', name: 'FAHAD', openingBalance: 0 });
  s().save('moves', IN({ id: 'in9', companyId: 'newco' }));
  s().save('entries', { id: 'tmp', companyId: 'newco', date: '2026-11-12', kind: 'PAYMENT', side: 'DEBIT', amount: 1, method: 'Cash' });
  s().remove('entries', 'tmp'); // added and removed before saving → never sent
  await flush();
  assert.deepEqual(ops.map((o) => `${o.op}:${o.table}:${(o.rows ?? o.ids)!.length}`), ['upsert:suppliers:1', 'upsert:stock:1']);
  assert.equal(ops[1].rows![0].type, 'IN');
  assert.equal(ops[1].rows![0].rate, 55);
  // editing it sends an update of the same row (no duplicate)
  ops.length = 0;
  s().save('moves', IN({ id: 'in9', companyId: 'newco', qty: 90 }));
  await flush();
  assert.deepEqual(ops.map((o) => `${o.op}:${o.table}:${o.rows![0].id}:${o.rows![0].qty}`), ['upsert:stock:in9:90']);
  stopSync();
});

test('Live updates from another device: shown here, never sent back, never over an unsaved edit here', async () => {
  ops.length = 0;
  hydrate(fixture());
  startSync();
  assert.ok(live, 'subscribed to live changes');
  const row = (id: string, name: string) => ({ id, name, opening_balance: 0, pos: 99 });
  // another device adds a company and renames it
  live!({ eventType: 'INSERT', table: 'suppliers', new: row('far', 'FAR AWAY'), old: {} });
  assert.equal(s().companies.find((c) => c.id === 'far')?.name, 'FAR AWAY');
  live!({ eventType: 'UPDATE', table: 'suppliers', new: row('far', 'FAR AWAY 2'), old: { id: 'far' } });
  assert.equal(s().companies.find((c) => c.id === 'far')?.name, 'FAR AWAY 2');
  await flush();
  assert.equal(ops.length, 0, 'what came from the database is not sent back');
  // an edit here that is not saved yet wins over an older copy coming in
  s().save('companies', { id: 'far', name: 'MINE', openingBalance: 0 });
  live!({ eventType: 'UPDATE', table: 'suppliers', new: row('far', 'OLD COPY'), old: { id: 'far' } });
  assert.equal(s().companies.find((c) => c.id === 'far')?.name, 'MINE');
  await flush();
  assert.deepEqual(ops.map((o) => `${o.op}:${o.table}:${o.rows![0].name}`), ['upsert:suppliers:MINE']);
  // deleted on the other device
  ops.length = 0;
  live!({ eventType: 'DELETE', table: 'suppliers', new: {}, old: { id: 'far' } });
  assert.equal(s().companies.some((c) => c.id === 'far'), false);
  await flush();
  assert.equal(ops.length, 0);
  stopSync();
  assert.equal(live, null, 'live updates stop with the sync');
});

/* ======================= Orders, production, customers ======================= */

test('Order is billed to the customer ledger; payment received reduces it; running balance', () => {
  s().save('customers', { id: 'noor', name: 'NOOR BRIDAL', openingBalance: 15000, openingDate: '2026-10-01' });
  s().save('orders', ORDER()); // 300 × 180 = 54,000
  assert.equal(cbal(), 69000);
  s().save('receipts', { id: 'r1', customerId: 'noor', orderId: 'o1', date: '2026-11-12', kind: 'PAYMENT', side: 'CREDIT', amount: 20000, method: 'Cash' });
  s().save('receipts', { id: 'r2', customerId: 'noor', date: '2026-11-13', kind: 'ADJUSTMENT', side: 'CREDIT', amount: 1000, note: 'discount' });
  s().save('receipts', { id: 'r3', customerId: 'noor', date: '2026-11-14', kind: 'ADJUSTMENT', side: 'DEBIT', amount: 500, note: 'courier' });
  assert.equal(cbal(), 69000 - 20000 - 1000 + 500);
  const led = customerLedger(s(), 'noor');
  assert.deepEqual(led.map((r) => r.balance), [15000, 69000, 49000, 48000, 48500]);
  assert.equal(led[1].ref, 'ORD-1001');
  assert.equal(led[1].billed, 54000);
  assert.equal(led.at(-1)!.balance, cbal());
  // stock and company ledgers are not touched by orders
  assert.equal(stock(), 0);
  assert.equal(bal(), 0);
});

test('Editing an order changes the bill; a cancelled order is not billed; deleting removes it', () => {
  s().save('orders', ORDER());
  s().save('orders', ORDER({ qty: 250 }));
  assert.equal(cbal(), 45000);
  assert.equal(s().orders.length, 1); // same order, updated
  s().save('orders', ORDER({ qty: 250, status: 'Cancelled' }));
  assert.equal(cbal(), 0);
  assert.match(customerLedger(s(), 'noor')[0].description, /CANCELLED/);
  s().save('orders', ORDER({ status: 'Delivered' }));
  assert.equal(orderBilled(s().orders[0]), 54000);
  s().remove('orders', 'o1');
  assert.equal(cbal(), 0);
});

test('Production adds up per order (all machines); overdue only while not delivered', () => {
  s().save('orders', ORDER());
  s().save('production', { id: 'p1', date: '2026-11-12', machineId: 'm1', orderId: 'o1', qty: 80 });
  s().save('production', { id: 'p2', date: '2026-11-13', machineId: 'm2', orderId: 'o1', qty: 70 });
  assert.equal(producedByOrder(s()).get('o1'), 150);
  s().save('production', { id: 'p2', date: '2026-11-13', machineId: 'm2', orderId: 'o1', qty: 60 }); // corrected
  assert.equal(producedByOrder(s()).get('o1'), 140);
  assert.equal(cbal(), 54000); // production does not change money
  assert.equal(isOverdue(s().orders[0], '2026-11-26'), true);
  assert.equal(isOverdue({ ...s().orders[0], status: 'Delivered' }, '2026-11-26'), false);
  assert.equal(isOverdue(s().orders[0], '2026-11-20'), false);
});

test('Sample orders are consistent: production linked to real orders and machines, finished orders fully produced', () => {
  const db = buildSeed();
  const produced = producedByOrder(db);
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  for (const p of db.production) {
    assert.ok(orders.has(p.orderId), 'production without order');
    assert.ok(db.machines.some((m) => m.id === p.machineId && m.active), 'production on unknown machine');
    assert.ok(p.qty > 0);
    assert.ok(p.date >= orders.get(p.orderId)!.date, 'produced before the order');
  }
  for (const o of db.orders) {
    const done = produced.get(o.id) || 0;
    if (o.status === 'Completed' || o.status === 'Delivered') assert.equal(done, o.qty, o.orderNo);
    if (o.status === 'Pending' || o.status === 'Cancelled') assert.equal(done, 0, o.orderNo);
    if (o.status === 'In Production') assert.ok(done > 0 && done < o.qty, o.orderNo);
  }
  const acc = customerAccounts(db);
  for (const c of db.customers) assert.equal(customerLedger(db, c.id).at(-1)?.balance ?? 0, acc.get(c.id)!.balance, c.name);
  assert.ok(db.receipts.every((r) => db.customers.some((c) => c.id === r.customerId)));
});

test('Order tables map to the database columns (design_no, quantity, reference_image, notes)', () => {
  const def = TABLES.find((t) => t.key === 'orders')!;
  const row = toRow(def, ORDER({ image: 'data:image/jpeg;base64,xx', note: 'rush' }) as unknown as Record<string, unknown>);
  assert.equal(row.design_no, 'D-101');
  assert.equal(row.quantity, 300);
  assert.equal(row.reference_image, 'data:image/jpeg;base64,xx');
  assert.equal(row.notes, 'rush');
  assert.equal(row.customer_id, 'noor');
  const prod = toRow(TABLES.find((t) => t.key === 'production')!, { id: 'p', date: '2026-11-12', machineId: 'm1', orderId: 'o1', qty: 5 });
  assert.deepEqual([prod.machine_id, prod.order_id, prod.quantity], ['m1', 'o1', 5]);
  // parents are saved before children
  const order = TABLES.map((t) => t.key);
  assert.ok(order.indexOf('customers') < order.indexOf('orders'));
  assert.ok(order.indexOf('orders') < order.indexOf('production'));
  assert.ok(order.indexOf('machines') < order.indexOf('production'));
  assert.ok(order.indexOf('orders') < order.indexOf('receipts'));
});

/* ======================= Employees ======================= */

test('Monthly stitches and attendance per employee; one entry per machine + shift per day', () => {
  const add = (date: string, shift: 'DAY' | 'NIGHT', stitches: number) => s().save('stitches', { id: stitchId(date, 'm1', shift), date, machineId: 'm1', shift, employeeId: 'haris', stitches });
  add('2026-11-01', 'DAY', 445000);
  add('2026-11-02', 'DAY', 412000);
  add('2026-11-02', 'NIGHT', 100000);
  add('2026-10-31', 'DAY', 999000); // another month
  add('2026-11-01', 'DAY', 450000); // correcting the same slot replaces it
  s().save('attendance', { id: attendanceId('2026-11-01', 'haris'), date: '2026-11-01', employeeId: 'haris', status: 'PRESENT' });
  s().save('attendance', { id: attendanceId('2026-11-02', 'haris'), date: '2026-11-02', employeeId: 'haris', status: 'LATE' });
  s().save('attendance', { id: attendanceId('2026-11-02', 'haris'), date: '2026-11-02', employeeId: 'haris', status: 'LEAVE' });
  const m = employeeMonth(s(), '2026-11').get('haris')!;
  assert.deepEqual(m, { stitches: 962000, shifts: 3, day: 2, night: 1, present: 1, late: 0, off: 0, leave: 1 });
  assert.equal(stock(), 0); // no effect on stock or money
});

test('Sample operators: one entry per slot, real people, one attendance mark per day', () => {
  const db = buildSeed();
  const slots = new Set<string>();
  for (const x of db.stitches) {
    const k = `${x.date}|${x.machineId}|${x.shift}`;
    assert.ok(!slots.has(k), k);
    slots.add(k);
    assert.ok(db.employees.some((e) => e.id === x.employeeId));
    assert.ok(db.machines.some((m) => m.id === x.machineId && m.active));
  }
  assert.equal(new Set(db.attendance.map((a) => `${a.date}|${a.employeeId}`)).size, db.attendance.length);
});

test('Employee tables map to the database columns', () => {
  const st = toRow(TABLES.find((t) => t.key === 'stitches')!, { id: 'x', date: '2026-11-01', machineId: 'm1', shift: 'DAY', employeeId: 'haris', stitches: 445000 });
  assert.deepEqual([st.machine_id, st.employee_id, st.shift, st.stitches, st.design], ['m1', 'haris', 'DAY', 445000, null]);
  const emp = toRow(TABLES.find((t) => t.key === 'employees')!, { id: 'e', name: 'A', role: 'Helper', active: true });
  assert.equal(emp.designation, 'Helper');
  const order = TABLES.map((t) => t.key);
  assert.ok(order.indexOf('machines') < order.indexOf('employees'));
  assert.ok(order.indexOf('employees') < order.indexOf('stitches'));
  assert.ok(order.indexOf('employees') < order.indexOf('attendance'));
});

/* ======================= Statements ======================= */

test('Statement: full ledger and a period with balance brought forward', () => {
  s().save('customers', { id: 'noor', name: 'NOOR <BRIDAL>', openingBalance: 1000, openingDate: '2026-09-01' });
  s().save('orders', ORDER({ date: '2026-10-05', qty: 10, rate: 100 }));
  s().save('receipts', { id: 'r1', customerId: 'noor', date: '2026-11-03', kind: 'PAYMENT', side: 'CREDIT', amount: 500, method: 'Cash' });
  const full = statementData(s(), 'customer', 'noor', {});
  assert.deepEqual([full.plus, full.minus, full.closing], [1000, 500, 1500]);
  const nov = statementData(s(), 'customer', 'noor', { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual([nov.broughtForward, nov.plus, nov.minus, nov.closing, nov.rows.length], [2000, 0, 500, 1500, 1]);
  const html = statementHTML(s(), 'customer', 'noor', {});
  assert.ok(html.includes('NOOR &lt;BRIDAL&gt;') && !html.includes('NOOR <BRIDAL>'), 'names are escaped');
  s().save('moves', IN({ rate: 55 }));
  assert.equal(statementData(s(), 'company', 'arshad', {}).closing, bal());
});

/* ======================= Material cost, expenses, profit ======================= */

const OUT = (id: string, date: string, qty: number, machineId = 'm1'): Move => ({ id, date, kind: 'OUT', itemId: 'seq301', qty, machineId });

test('Stock OUT is costed at the rate in force on its date; later price changes do not change it', () => {
  s().save('moves', IN({ id: 'a', date: '2026-10-05', rate: 50 }));
  s().save('moves', OUT('o1', '2026-10-10', 10));
  s().save('moves', IN({ id: 'b', date: '2026-11-05', rate: 60 }));
  s().save('moves', OUT('o2', '2026-11-05', 10, 'm2'));
  const cost = () => Object.fromEntries(outCosts(s()).map((c) => [c.id, c.amount]));
  assert.deepEqual(cost(), { o1: 500, o2: 600 });
  s().save('moves', IN({ id: 'c', date: '2026-11-20', rate: 90 })); // price goes up later
  assert.deepEqual(cost(), { o1: 500, o2: 600 });
  s().save('moves', IN({ id: 'a', date: '2026-10-05', rate: 52 })); // a corrected bill rate does flow through
  assert.deepEqual(cost(), { o1: 520, o2: 600 });
});

test('Cost rate falls back: rate list, then opening rate, then a later rate, else none', () => {
  const at = (date: string) => costBook(s())('seq301', date);
  assert.deepEqual(at('2026-11-01'), { rate: 0, basis: 'none' });
  s().save('rates', { id: 'r1', itemId: 'seq301', rate: 56, effectiveDate: '2026-11-10' });
  assert.deepEqual(at('2026-11-01'), { rate: 56, basis: 'later rate' });
  assert.deepEqual(at('2026-11-12'), { rate: 56, basis: 'rate list' });
  s().save('items', { ...s().items[0], openingRate: 40 });
  assert.deepEqual(at('2026-11-01'), { rate: 40, basis: 'opening' });
  assert.deepEqual(at('2026-11-12'), { rate: 56, basis: 'rate list' });
  s().save('moves', IN({ id: 'a', date: '2026-11-11', rate: 58 }));
  assert.deepEqual(at('2026-11-12'), { rate: 58, basis: 'purchase' });
});

test('Monthly profit = order billing - (material used + expenses), only for that month', () => {
  s().save('orders', ORDER()); // Nov: 54,000
  s().save('orders', ORDER({ id: 'o2', orderNo: 'ORD-2', status: 'Cancelled' }));
  s().save('orders', ORDER({ id: 'o3', orderNo: 'ORD-3', date: '2026-10-10', deliveryDate: undefined }));
  s().save('moves', IN({ id: 'a', qty: 100, rate: 55 }));
  s().save('moves', OUT('x1', '2026-11-12', 20));
  s().save('moves', OUT('x2', '2026-12-01', 5));
  s().save('expenses', { id: 'e1', date: '2026-11-03', category: 'Diesel / Generator', amount: 4500 });
  s().save('expenses', { id: 'e2', date: '2026-10-30', category: 'Rent', amount: 60000 });
  const p = monthProfit(s(), '2026-11');
  assert.deepEqual(p.lines.map((l) => [l.key, l.amount]), [['materials', 1100], ['expenses', 4500], ['salaries', 0]]);
  assert.deepEqual([p.billing, p.orders, p.costs, p.profit, p.unpriced], [54000, 1, 5600, 48400, 0]);
  // paying the company is not a cost (material is counted when used)
  s().save('entries', { id: 'p1', companyId: 'arshad', date: '2026-11-15', kind: 'PAYMENT', side: 'DEBIT', amount: 5000, method: 'Cash' });
  assert.equal(monthProfit(s(), '2026-11').costs, 5600);
  const empty = monthProfit(s(), '2025-01');
  assert.deepEqual([empty.billing, empty.costs, empty.profit], [0, 0, 0]);
});

test('Expense table maps description to title and note to notes; sample costs are all priced', () => {
  const def = TABLES.find((t) => t.key === 'expenses')!;
  const row = toRow(def, { id: 'e', date: '2026-11-01', category: 'Transport', description: 'Rickshaw', amount: 1800, note: 'x' });
  assert.deepEqual([row.title, row.category, row.amount, row.notes], ['Rickshaw', 'Transport', 1800, 'x']);
  assert.equal(toRow(def, { id: 'e', date: '2026-11-01', category: 'Rent', amount: 1 }).title, null);
  assert.deepEqual(fromRow(def, { id: 'e', date: '2026-11-01', category: 'Rent', title: 'Factory rent', amount: '180000', notes: null }), { id: 'e', date: '2026-11-01', category: 'Rent', description: 'Factory rent', amount: 180000 });
  const db = buildSeed();
  assert.ok(db.expenses.length > 0 && db.expenses.every((e) => e.amount > 0 && e.category));
  assert.ok(outCosts(db).every((c) => c.basis !== 'none' && c.amount > 0), 'sample Stock OUT without a rate');
});

test('Stock catalog: 112 items with zero stock and no transactions; clearing sample data keeps them', () => {
  const items = catalogItems();
  const count = (id: string) => items.filter((i) => i.categoryId === id).length;
  assert.deepEqual(['seq', 'zari', 'thread', 'dori', 'parts'].map(count), [48, 6, 5, 4, 49]);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.ok(items.every((i) => i.openingQty === 0 && !i.minQty && !i.openingRate));
  const device = items.filter((i) => i.group === 'Device Parts').map((i) => i.name);
  assert.deepEqual(device.slice(2, 4), ['Twin Cutter Bara L', 'Twin Cutter Bara R']);
  assert.ok(items.every((i) => i.categoryId !== 'parts' || CATALOG_CATEGORIES[4].groups.includes(i.group!)));
  const db = buildSeed();
  assert.deepEqual([db.moves.length, db.rates.length, db.entries.length], [0, 0, 0]);
  s().importData(db);
  s().clearSample();
  assert.equal(s().items.length, items.length);
  assert.equal(s().orders.length, 0);
});


/* ======================= Start new month / Factory reset ======================= */

test('Start new month: clears only stock IN / OUT and company entries (kept in the month archive), every balance and cost stays the same', () => {
  const st = s();
  st.save('rates', { id: 'r1', itemId: 'seq301', rate: 40, effectiveDate: '2026-09-01' });
  st.save('moves', IN({ id: 'a', date: '2026-10-05', qty: 100, rate: 50 }));
  st.save('moves', IN({ id: 'b', date: '2026-10-20', qty: 20, rate: 52, companyId: 'candle' }));
  st.save('moves', { id: 'o1', date: '2026-10-10', kind: 'OUT', itemId: 'seq301', qty: 30, machineId: 'm1' });
  st.save('moves', { id: 'r', date: '2026-10-12', kind: 'RETURN', itemId: 'seq301', qty: 5, companyId: 'arshad', rate: 50 });
  st.save('moves', { id: 'adj', date: '2026-10-15', kind: 'ADJ', itemId: 'seq301', qty: -2, note: 'EMPTY' });
  st.save('moves', { id: 'o2', date: '2026-11-03', kind: 'OUT', itemId: 'seq301', qty: 10, machineId: 'm2' }); // next month: costed at the October rate
  st.save('entries', { id: 'p1', companyId: 'arshad', date: '2026-10-25', kind: 'PAYMENT', side: 'DEBIT', amount: 1000, method: 'Cash' });
  st.save('entries', { id: 'p2', companyId: 'arshad', date: '2026-11-02', kind: 'PAYMENT', side: 'DEBIT', amount: 500, method: 'Cash' });
  st.save('orders', ORDER({ date: '2026-10-08', status: 'Delivered' }));
  st.save('receipts', { id: 'rc', customerId: 'noor', date: '2026-10-28', kind: 'PAYMENT', side: 'CREDIT', amount: 4000, method: 'Cash' });
  st.save('expenses', { id: 'e', date: '2026-10-03', category: 'Rent', amount: 9000 });
  const before = getDBFromStore();

  const plan = planRollover(before, '2026-10');
  assert.deepEqual(plan.stock.map((m) => m.id).sort(), ['a', 'b', 'o1', 'r']); // ADJ kept in the app
  assert.deepEqual(plan.entries.map((e) => e.id), ['p1']);
  assert.deepEqual(plan.months, ['2026-10']);
  const after = applyRollover(before, plan);

  // stock, company and customer balances unchanged
  assert.deepEqual([...stockByItem(after)], [...stockByItem(before)]);
  for (const [id, a] of companyAccounts(before)) assert.equal(companyAccounts(after).get(id)!.balance, a.balance, id);
  for (const [id, a] of customerAccounts(before)) assert.equal(customerAccounts(after).get(id)!.balance, a.balance, id);
  assert.equal(after.items[0].openingQty, 100 + 20 - 30 - 5);
  assert.equal(after.companies.find((c) => c.id === 'arshad')!.openingBalance, 5000 - 250 - 1000);
  assert.equal(after.companies.find((c) => c.id === 'arshad')!.openingDate, '2026-11-01');
  // costs and profit of the closed month and the next month unchanged
  for (const m of ['2026-10', '2026-11']) assert.deepEqual(monthProfit(after, m), monthProfit(before, m), m);
  assert.deepEqual(outCosts(after, '2026-11').map((c) => c.amount), [520]);
  assert.equal(after.closings[0].summary.materials.byMachine.m1, 30 * 50);
  // orders, customer payments, expenses, the adjustment and November entries are kept
  assert.deepEqual([after.orders.length, after.receipts.length, after.expenses.length, after.rates.length], [1, 1, 1, 1]);
  assert.deepEqual(after.moves.map((m) => m.id).sort(), ['adj', 'o2']);
  assert.deepEqual(after.entries.map((e) => e.id), ['p2']);
  // cannot close October twice, and October is locked for new entries
  assert.throws(() => planRollover(after, '2026-10'), /already closed/);
  assert.deepEqual(closableMonths(after, '2026-12'), ['2026-11']);
  useStore.setState({ ...after });
  s().save('moves', IN({ id: 'late', date: '2026-10-30' }));
  assert.equal(s().moves.some((m) => m.id === 'late'), false);
  s().save('moves', IN({ id: 'ok', date: '2026-11-04' }));
  assert.equal(s().moves.some((m) => m.id === 'ok'), true);
});

test('Start new month payload uses database column names; factory reset keeps only the catalogue and machines', () => {
  s().save('moves', IN({ id: 'a', date: '2026-10-05' }));
  const plan = planRollover(getDBFromStore(), '2026-10');
  const p = rolloverPayload(plan);
  assert.deepEqual(p.stock[0], { id: 'a', item_id: 'seq301', type: 'IN', qty: 100, rate: 55, company_id: 'arshad', date: '2026-10-05' });
  assert.equal(p.through, '2026-10-31');
  const reset = applyFactoryReset({ ...buildSeed(), closings: plan.closings });
  assert.equal(reset.items.length, 112);
  assert.ok(reset.items.every((i) => i.openingQty === 0));
  assert.deepEqual([reset.companies.length, reset.customers.length, reset.employees.length, reset.orders.length, reset.closings.length, reset.machines.length], [0, 0, 0, 0, 0, 6]);
  assert.equal(reset.settings.isSample, false);
  const fp = factoryResetPayload();
  assert.equal(fp.items.length, 112);
  assert.equal(fp.items[0].category_id, 'seq');
});

/* ======================= Exchange with partners ======================= */

test('Exchange: material sent / received changes stock only; cash settles the balance; nothing in profit or payables', () => {
  s().save('moves', IN({ date: '2026-11-02' })); // 100 in stock, payable 5,500
  s().save('partners', { id: 'bro', name: 'BROTHER (UPPER FLOOR)', openingBalance: 1000, active: true }); // they owed us 1,000
  const before = { profit: monthProfit(s(), '2026-11'), payable: bal() };
  s().save('exchange', { id: 'x1', partnerId: 'bro', date: '2026-11-05', kind: 'SENT', itemId: 'seq301', qty: 30, rate: 60 }); // +1,800
  s().save('exchange', { id: 'x2', partnerId: 'bro', date: '2026-11-07', kind: 'RECEIVED', itemId: 'seq301', qty: 10, rate: 70 }); // −700
  s().save('exchange', { id: 'x3', partnerId: 'bro', date: '2026-11-09', kind: 'GOT', amount: 1500, method: 'Cash' }); // −1,500
  assert.equal(stock(), 100 - 30 + 10);
  assert.equal(stockLines(s()).get('seq301')!.exchange, -20);
  assert.equal(stockAfter(s(), 'seq301', undefined, 'x1'), 110); // the edit form checks the stock without that line
  const a = partnerAccount(s(), 'bro');
  assert.deepEqual([a.opening, a.sent, a.received, a.paid, a.got, a.balance], [1000, 1800, 700, 0, 1500, 600]); // they still owe us 600
  assert.deepEqual(partnerKhata(s(), 'bro').map((k) => k.balance), [2800, 2100, 600]);
  assert.equal(partnerAccount(s(), 'bro', '2026-11-06').balance, 2800);
  // kept apart: profit, expenses and the supplier payable do not move
  assert.deepEqual(monthProfit(s(), '2026-11'), before.profit);
  assert.equal(bal(), before.payable);
  assert.equal(companyLedger(s(), 'arshad').length, 1);
});

test('Exchange survives Start New Month (stock and balance unchanged), is locked in closed months, and factory reset clears it', () => {
  s().save('moves', IN({ id: 'a', date: '2026-10-05' }));
  s().save('partners', { id: 'bro', name: 'BRO', openingBalance: 0, active: true });
  s().save('exchange', { id: 'x1', partnerId: 'bro', date: '2026-10-08', kind: 'SENT', itemId: 'seq301', qty: 15, rate: 50 });
  s().save('exchange', { id: 'x2', partnerId: 'bro', date: '2026-10-20', kind: 'PAID', amount: 200 });
  const before = getDBFromStore();
  const plan = planRollover(before, '2026-10');
  assert.equal(plan.kept.exchange, 2);
  assert.ok(plan.stock.every((m) => m.id === 'a')); // only the purchase is folded; exchange lines stay
  const after = applyRollover(before, plan);
  assert.equal(after.items[0].openingQty, 100); // opening carries IN only; the exchange line still counts on top
  assert.equal(stockByItem(after).get('seq301'), 85);
  assert.equal(partnerAccount(after, 'bro').balance, 750 + 200);
  useStore.setState({ ...after });
  s().save('exchange', { id: 'late', partnerId: 'bro', date: '2026-10-30', kind: 'RECEIVED', itemId: 'seq301', qty: 1, rate: 1 });
  assert.equal(s().exchange.some((e) => e.id === 'late'), false);
  const reset = applyFactoryReset(getDBFromStore());
  assert.deepEqual([reset.partners.length, reset.exchange.length], [0, 0]);
});

test('Exchange tables map to the database columns', () => {
  const def = TABLES.find((t) => t.key === 'exchange')!;
  const row = toRow(def, { id: 'x', partnerId: 'bro', date: '2026-11-01', kind: 'SENT', itemId: 'seq301', qty: 2, rate: 5, note: 'n' });
  assert.deepEqual(row, { id: 'x', partner_id: 'bro', date: '2026-11-01', kind: 'SENT', item_id: 'seq301', qty: 2, rate: 5, amount: null, method: null, note: 'n' });
  assert.deepEqual(fromRow(def, { ...row, qty: '2', rate: '5' }), { id: 'x', partnerId: 'bro', date: '2026-11-01', kind: 'SENT', itemId: 'seq301', qty: 2, rate: 5, note: 'n' });
  const pdef = TABLES.find((t) => t.key === 'partners')!;
  assert.deepEqual(toRow(pdef, { id: 'bro', name: 'BRO', openingBalance: -300, active: true }), { id: 'bro', name: 'BRO', opening_balance: -300, opening_date: null, notes: null, active: true });
});

test('Exchange: several partners each keep their own balance; stock adds up across all of them', () => {
  s().save('moves', IN({ date: '2026-11-02' })); // 100 in stock
  s().save('partners', { id: 'up', name: 'UPPER FLOOR', openingBalance: 0, active: true });
  s().save('partners', { id: 'raza', name: 'RAZA EMBROIDERY', openingBalance: -400, active: true }); // we owed them 400
  s().save('exchange', { id: 'u1', partnerId: 'up', date: '2026-11-03', kind: 'SENT', itemId: 'seq301', qty: 10, rate: 50 });
  s().save('exchange', { id: 'r1', partnerId: 'raza', date: '2026-11-04', kind: 'RECEIVED', itemId: 'seq301', qty: 25, rate: 40 });
  s().save('exchange', { id: 'r2', partnerId: 'raza', date: '2026-11-05', kind: 'PAID', amount: 900 });
  assert.equal(stock(), 100 - 10 + 25);
  assert.equal(partnerAccount(s(), 'up').balance, 500); // they owe us
  assert.equal(partnerAccount(s(), 'raza').balance, -400 - 1000 + 900); // we owe 500
  assert.deepEqual(partnerKhata(s(), 'up').map((k) => k.entry.id), ['u1']);
  assert.deepEqual(partnerKhata(s(), 'raza').map((k) => k.entry.id), ['r1', 'r2']);
  // moving a line to the other partner moves its value, not the stock
  s().save('exchange', { id: 'u1', partnerId: 'raza', date: '2026-11-03', kind: 'SENT', itemId: 'seq301', qty: 10, rate: 50 });
  assert.equal(stock(), 115);
  assert.deepEqual([partnerAccount(s(), 'up').balance, partnerAccount(s(), 'raza').balance], [0, 0]);
});

/* ======================= Advances sheet ======================= */

test('Advances sheet: many lines per person add up in Month pay; editing, ticking and deleting stay in step', async () => {
  const { payFor } = await import('../src/store/payroll');
  s().save('employees', { id: 'ali', name: 'ALI', active: true, payType: 'FIXED', payRate: 30000 });
  s().save('employees', { id: 'asad', name: 'ASAD', active: true, payType: 'FIXED', payRate: 20000 });
  const ali = () => payFor(s(), s().employees.find((e) => e.id === 'ali')!, '2026-11');
  // typed down the sheet like the Excel register: the same name on several lines
  s().save('advances', { id: 'a1', employeeId: 'ali', date: '2026-11-02', amount: 5000, method: 'Cash' });
  s().save('advances', { id: 'a2', employeeId: 'asad', date: '2026-11-02', amount: 3000, method: 'Cash' });
  s().save('advances', { id: 'a3', employeeId: 'ali', date: '2026-11-09', amount: 2500, method: 'Cash' });
  assert.deepEqual([ali().advances, ali().net], [7500, 22500]);
  // edit the amount in place → the deduction follows
  s().save('advances', { ...s().advances.find((a) => a.id === 'a3')!, amount: 4000 });
  assert.deepEqual([ali().advances, ali().net], [9000, 21000]);
  // the tick changes nothing in the pay
  s().save('advances', { ...s().advances.find((a) => a.id === 'a1')!, checked: true });
  assert.equal(s().advances.find((a) => a.id === 'a1')!.checked, true);
  assert.equal(ali().advances, 9000);
  // a line moved to the next month leaves this month's pay
  s().save('advances', { ...s().advances.find((a) => a.id === 'a3')!, date: '2026-12-01' });
  assert.equal(ali().advances, 5000);
  s().remove('advances', 'a1');
  assert.equal(ali().advances, 0);
  // the tick is saved in its own column
  const def = TABLES.find((t) => t.key === 'advances')!;
  assert.deepEqual(toRow(def, { id: 'x', employeeId: 'ali', date: '2026-11-03', amount: 100, checked: true }), { id: 'x', employee_id: 'ali', date: '2026-11-03', amount: 100, method: null, note: null, checked: true });
  assert.deepEqual(fromRow(def, { id: 'x', employee_id: 'ali', date: '2026-11-03', amount: '100', method: null, note: null, checked: null }), { id: 'x', employeeId: 'ali', date: '2026-11-03', amount: 100 });
});
