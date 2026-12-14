// Closed-month archives and the yearly Excel workbook. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type ExcelJS from 'exceljs';
import { applyRollover, planRollover, rolloverPayload } from '../src/lib/monthClose';
import { fullHistory, summaryOnlyMonths } from '../src/lib/history';
import { buildYearWorkbook, exportChoices, monthTab, monthsWithData } from '../src/lib/yearExport';
import { companyAccounts, monthProfit, stockByItem } from '../src/store/selectors';
import type { DB, Move } from '../src/types';

function base(): DB {
  return {
    settings: { factoryName: 'Test', isSample: false },
    categories: [{ id: 'seq', name: 'SEQ', fields: ['size', 'type', 'code'], groups: [], sort: 1 }],
    companies: [
      { id: 'arshad', name: 'ARSHAD', openingBalance: 5000 },
      { id: 'candle', name: 'CANDLE', openingBalance: 0 },
    ],
    machines: [{ id: 'm1', name: '1ST', active: true }, { id: 'm2', name: '2ND', active: true }],
    items: [
      { id: 'seq301', categoryId: 'seq', size: '3MM', type: 'PLANE', code: '301', openingQty: 10, active: true },
      { id: 'seq302', categoryId: 'seq', size: '5MM', type: 'CUP', code: '302', openingQty: 0, active: true },
    ],
    rates: [],
    moves: [],
    entries: [],
    customers: [{ id: 'noor', name: 'NOOR BRIDAL', openingBalance: 0 }],
    orders: [{ id: 'o1', orderNo: '1001', date: '2026-10-08', customerId: 'noor', design: 'D-1', qty: 100, rate: 150, status: 'Delivered' }],
    production: [{ id: 'p1', date: '2026-10-09', machineId: 'm1', orderId: 'o1', qty: 100 }],
    receipts: [{ id: 'rc', customerId: 'noor', date: '2026-11-02', kind: 'PAYMENT', side: 'CREDIT', amount: 6000, method: 'Cash' }],
    employees: [{ id: 'ali', name: 'ALI', active: true, payType: 'STITCH', payRate: 400 }],
    stitches: [{ id: 'st1', date: '2026-10-09', machineId: 'm1', shift: 'DAY', employeeId: 'ali', stitches: 420000 }],
    attendance: [],
    advances: [{ id: 'ad1', employeeId: 'ali', date: '2026-10-15', amount: 500 }],
    payroll: [],
    expenses: [{ id: 'e1', date: '2026-11-03', category: 'Diesel', amount: 2500 }],
    closings: [],
    archives: [],
    partners: [],
    exchange: [],
  };
}
const IN = (o: Partial<Move>): Move => ({ id: 'x', date: '2026-10-05', kind: 'IN', itemId: 'seq301', qty: 100, companyId: 'arshad', billNo: 'B1', rate: 50, ...o });

/** Two months of stock and company entries */
function withEntries(): DB {
  const db = base();
  db.moves = [
    IN({ id: 'a', date: '2026-10-05' }),
    IN({ id: 'b', date: '2026-10-20', itemId: 'seq302', qty: 40, rate: 80, companyId: 'candle', billNo: 'C7' }),
    { id: 'o1', date: '2026-10-10', kind: 'OUT', itemId: 'seq301', qty: 30, machineId: 'm1' },
    { id: 'r', date: '2026-10-12', kind: 'RETURN', itemId: 'seq301', qty: 5, companyId: 'arshad', rate: 50 },
    { id: 'adj', date: '2026-10-15', kind: 'ADJ', itemId: 'seq301', qty: -2, note: 'EMPTY' },
    IN({ id: 'c', date: '2026-11-06', qty: 50, rate: 55, billNo: 'B2' }),
    { id: 'o2', date: '2026-11-08', kind: 'OUT', itemId: 'seq302', qty: 12, machineId: 'm2' },
  ];
  db.entries = [
    { id: 'p1', companyId: 'arshad', date: '2026-10-25', kind: 'PAYMENT', side: 'DEBIT', amount: 1000, method: 'Cash' },
    { id: 'p2', companyId: 'candle', date: '2026-11-12', kind: 'PAYMENT', side: 'DEBIT', amount: 900, method: 'Online' },
    { id: 'j1', companyId: 'arshad', date: '2026-11-14', kind: 'ADJUSTMENT', side: 'CREDIT', amount: 120, note: 'freight' },
  ];
  return db;
}

const canon = (o: object) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))));
const same = <T extends { id: string }>(a: T[], b: T[]) => assert.deepEqual([...a].sort((x, y) => x.id.localeCompare(y.id)).map(canon), [...b].sort((x, y) => x.id.localeCompare(y.id)).map(canon));

async function cells(db: DB) {
  const wb: ExcelJS.Workbook = await buildYearWorkbook(db, exportChoices(db)[0]);
  const out: Record<string, string[]> = {};
  wb.eachSheet((ws) => {
    const lines: string[] = [];
    ws.eachRow((row, r) => lines.push(`${r}:${JSON.stringify(row.values)}`));
    out[ws.name] = lines;
  });
  return out;
}

test('every closed month is archived in full, and the full history comes back exactly', () => {
  const before = withEntries();
  const oct = planRollover(before, '2026-10');
  assert.deepEqual(oct.archives.map((a) => a.id), ['2026-10']);
  assert.deepEqual(oct.archives[0].data.moves.map((m) => m.id).sort(), ['a', 'b', 'o1', 'r']);
  assert.deepEqual(oct.archives[0].data.items, oct.items.map((x) => ({ id: x.id, old: x.old })));
  const p = rolloverPayload(oct);
  assert.equal(p.archives.length, 1);
  assert.equal(p.archives[0].data.moves.length, p.stock.length);

  const afterOct = applyRollover(before, oct);
  const nov = planRollover(afterOct, '2026-11');
  const afterNov = applyRollover(afterOct, nov);
  assert.deepEqual(afterNov.moves.map((m) => m.id), ['adj']);
  assert.equal(afterNov.entries.length, 0);
  assert.deepEqual(afterNov.archives.map((a) => a.id), ['2026-10', '2026-11']);

  // balances in the app unchanged
  assert.deepEqual([...stockByItem(afterNov)], [...stockByItem(before)]);
  for (const [id, a] of companyAccounts(before)) assert.equal(companyAccounts(afterNov).get(id)!.balance, a.balance, id);

  // rebuilt history = the data before both closes
  const h = fullHistory(afterNov);
  same(h.moves, before.moves);
  same(h.entries, before.entries);
  same(h.items, before.items);
  same(h.companies, before.companies);
  assert.equal(h.closings.length, 0);
  for (const m of ['2026-10', '2026-11']) assert.deepEqual(monthProfit(h, m), monthProfit(before, m), m);

  // a company deleted after its month was closed still shows in the history
  const gone = { ...afterNov, companies: afterNov.companies.filter((c) => c.id !== 'candle') };
  assert.equal(fullHistory(gone).companies.find((c) => c.id === 'candle')?.name, 'CANDLE');
});

test('yearly workbook: Summary + one tab per month, identical before and after closing', async () => {
  const before = withEntries();
  assert.deepEqual(monthsWithData(before), ['2026-10', '2026-11']);
  const a = await cells(before);
  assert.deepEqual(Object.keys(a), ['Summary', 'Oct 26', 'Nov 26']);
  const flat = (name: string) => a[name].join('\n');
  for (const part of ['MONTHLY PROFIT SUMMARY', 'STOCK & INVENTORY MOVEMENT', 'COMPANIES / SUPPLIERS', 'CUSTOMERS & ORDERS', 'STAFF PAYROLL & ADVANCES', 'DAILY EXPENSES']) {
    assert.ok(flat('Oct 26').includes(part), part);
    assert.ok(flat('Nov 26').includes(part), part);
  }
  assert.ok(flat('Oct 26').includes('ARSHAD'));
  assert.ok(flat('Nov 26').includes('Diesel'));

  const closed = applyRollover(applyRollover(before, planRollover(before, '2026-10')), planRollover(applyRollover(before, planRollover(before, '2026-10')), '2026-11'));
  const b = await cells(closed);
  assert.deepEqual(Object.keys(b), Object.keys(a));
  for (const name of Object.keys(a)) {
    a[name].forEach((line, i) => {
      if (line !== b[name][i]) assert.match(line + b[name][i], /Closed month|not closed yet/, `${name} row ${i + 1}`);
    });
  }
});

test('year choices, tab names and months closed before archives existed', () => {
  const db = withEntries();
  db.expenses.push({ id: 'e2', date: '2027-01-04', category: 'Rent', amount: 9000 });
  assert.deepEqual(exportChoices(db).map((c) => c.key), ['2027', '2026', 'all']);
  assert.deepEqual(exportChoices(db)[1].months, ['2026-10', '2026-11']);
  assert.equal(monthTab('2027-01'), 'Jan 27');
  assert.equal(monthTab('2026-11'), 'Nov 26');
  // an old close with no archive: only its summary is known
  const old = { ...db, closings: [{ id: '2026-09', throughDate: '2026-09-30', summary: { materials: { total: 700, byMachine: {}, byMachineCategory: {}, unpriced: 0 }, lastRates: {}, cleared: { stock: 3, entries: 0 } } }] };
  assert.deepEqual([...summaryOnlyMonths(old)], ['2026-09']);
  assert.equal(monthsWithData(old)[0], '2026-09');
  assert.equal(monthProfit(fullHistory(old), '2026-09').lines[0].amount, 700);
});

test('yearly workbook: exchange is its own part (7), stock shows Exchange ±, same after closing', async () => {
  const db = withEntries();
  db.partners = [{ id: 'bro', name: 'BROTHER UPPER', openingBalance: 500, active: true }];
  db.exchange = [
    { id: 'x1', partnerId: 'bro', date: '2026-10-09', kind: 'SENT', itemId: 'seq301', qty: 10, rate: 60, note: 'lent' },
    { id: 'x2', partnerId: 'bro', date: '2026-11-03', kind: 'GOT', amount: 600, method: 'Cash' },
  ];
  const a = await cells(db);
  const oct = a['Oct 26'].join('\n');
  assert.ok(oct.includes('7  EXCHANGE — NOT PART OF PROFIT'));
  assert.ok(oct.includes('BROTHER UPPER — every entry'));
  assert.ok(oct.includes('Exchange ±'));
  assert.ok(a['Nov 26'].join('\n').includes('Cash we got'));
  // the profit lines are not changed by the exchange (only the month-end stock value is)
  const plain = await cells(withEntries());
  const profitRows = (x: Record<string, string[]>) => x['Oct 26'].slice(0, x['Oct 26'].findIndex((l) => l.includes('Month-end position')));
  assert.deepEqual(profitRows(a), profitRows(plain));
  // closing October and November does not change a single exchange cell
  const once = applyRollover(db, planRollover(db, '2026-10'));
  const closed = applyRollover(once, planRollover(once, '2026-11'));
  const b = await cells(closed);
  for (const name of Object.keys(a)) a[name].forEach((line, i) => line !== b[name][i] && assert.match(line + b[name][i], /Closed month|not closed yet/, `${name} row ${i + 1}`));
});

test('yearly workbook: the Advances given table numbers the lines and shows the tick', async () => {
  const db = withEntries();
  db.advances = [
    { id: 'ad1', employeeId: 'ali', date: '2026-10-15', amount: 500, checked: true },
    { id: 'ad2', employeeId: 'ali', date: '2026-10-20', amount: 700 },
  ];
  const oct = (await cells(db))['Oct 26'];
  const head = oct.find((l) => l.includes('"ADV (Rs)"') && l.includes('"Checked"'));
  assert.ok(head, 'header row');
  assert.ok(oct.some((l) => l.includes('"✓"') && l.includes('500')));
  assert.ok(oct.some((l) => l.includes('700') && !l.includes('"✓"') && l.includes('ALI')));
});
