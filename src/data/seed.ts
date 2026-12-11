// Starting data. The stock items are the factory's real catalog (./catalog.ts) with zero stock.
// Orders, customers, operators and expenses are SAMPLE records (made up) for trying the software;
// Settings -> "Factory reset" removes them and keeps the catalog items. Dates are relative to today.

import type { Advance, Attendance, Company, Customer, DB, Employee, Expense, ExchangeEntry, Machine, Order, Production, Receipt, Shift, StitchEntry } from '../types';
import { CATALOG_CATEGORIES, catalogItems } from './catalog';
import { addDays, toISODate } from '../lib/format';
import { attendanceId, stitchId } from '../store/selectors';

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSeed(factoryName = 'M.EJAZ EMBROIDERY FACTORY'): DB {
  const T = toISODate(new Date());

  // ---------- stock: the real catalog, with no quantities, rates or transactions ----------
  const categories = CATALOG_CATEGORIES.map((c) => ({ ...c }));
  const items = catalogItems();
  const companies: Company[] = ['ARSHAD', 'CANDLE', 'RAFIQ', 'BILAL', 'AKIF', 'AMIR', 'FAHAD'].map((name, i) => ({ id: `co${i + 1}`, name, openingBalance: 0 }));

  // ---------- machines (m5/m6 are older ones kept switched off) ----------
  const machines: Machine[] = [
    { id: 'm1', name: '1ST', active: true },
    { id: 'm2', name: '2ND', active: true },
    { id: 'm3', name: '3RD', active: true },
    { id: 'm4', name: '4TH', active: true },
    { id: 'm5', name: 'Machine 5 (old)', active: false },
    { id: 'm6', name: 'Machine 6 (old)', active: false },
  ];

  return { settings: { factoryName, isSample: true }, categories, companies, machines, items, rates: [], moves: [], entries: [], closings: [], archives: [], ...buildOrderSeed(T), ...buildStaffSeed(T), ...buildExpenseSeed(T), ...buildExchangeSeed(T, items) };
}

/** Sample exchange with two partners (made up): material both ways and cash settlements. */
function buildExchangeSeed(T: string, items: DB['items']): Pick<DB, 'partners' | 'exchange'> {
  const D = (off: number) => addDays(T, off);
  const [a, b] = items;
  const partners = [
    { id: 'fp1', name: 'UPPER FLOOR (BROTHER)', openingBalance: 0, active: true },
    { id: 'fp2', name: 'RAZA EMBROIDERY', openingBalance: 1500, openingDate: D(-30), active: true },
  ];
  const exchange: ExchangeEntry[] = a && b
    ? [
        { id: 'fx1', partnerId: 'fp1', date: D(-20), kind: 'RECEIVED', itemId: a.id, qty: 20, rate: 450, note: 'Borrowed for urgent order' },
        { id: 'fx2', partnerId: 'fp1', date: D(-12), kind: 'RECEIVED', itemId: b.id, qty: 5, rate: 1200 },
        { id: 'fx3', partnerId: 'fp1', date: D(-6), kind: 'SENT', itemId: a.id, qty: 6, rate: 450, note: 'Returned part' },
        { id: 'fx4', partnerId: 'fp1', date: D(-2), kind: 'PAID', amount: 5000, method: 'Cash' },
        { id: 'fx5', partnerId: 'fp2', date: D(-4), kind: 'SENT', itemId: a.id, qty: 4, rate: 470 },
        { id: 'fx6', partnerId: 'fp2', date: D(-1), kind: 'GOT', amount: 2000, method: 'Online' },
      ]
    : [];
  return { partners, exchange };
}

/** Sample customers, orders, daily production and customer payments (made up). */
function buildOrderSeed(T: string): Pick<DB, 'customers' | 'orders' | 'production' | 'receipts'> {
  const r = rng(2811); // separate random stream, so the stock sample above never changes
  const D = (off: number) => addDays(T, off);
  const customers: Customer[] = [
    { id: 'cu1', name: 'NOOR BRIDAL', city: 'Karachi', phone: '0300-0000001', openingBalance: 15000, openingDate: D(-60) },
    { id: 'cu2', name: 'ZAINAB COUTURE', city: 'Karachi', openingBalance: 0 },
    { id: 'cu3', name: 'SITARA WEDDING WEAR', city: 'Lahore', openingBalance: 0 },
    { id: 'cu4', name: 'AL MADINA CLOTH HOUSE', city: 'Faisalabad', openingBalance: 0 },
    { id: 'cu5', name: 'HANIA DESIGNS', city: 'Karachi', openingBalance: 0 },
  ];
  // [customer, days ago, design, garment, qty, rate, status, days to deliver]
  const list: [string, number, string, string, number, number, Order['status'], number][] = [
    ['cu1', 42, 'D-101 Rose Jaal', 'Kameez front', 300, 180, 'Delivered', 14],
    ['cu3', 38, 'D-114 Tilla Border', 'Dupatta', 200, 260, 'Delivered', 15],
    ['cu2', 33, 'D-120 Sequin Buti', 'Shirt', 400, 140, 'Delivered', 16],
    ['cu4', 27, 'D-131 Mirror Neck', 'Neckline', 600, 95, 'Completed', 18],
    ['cu1', 22, 'D-138 Bridal Kali', 'Lehenga panel', 120, 950, 'In Production', 25],
    ['cu5', 18, 'D-142 Gota Daman', 'Daman', 350, 120, 'In Production', 15],
    ['cu2', 14, 'D-150 Zari Phool', 'Kurti', 250, 210, 'In Production', 10],
    ['cu3', 9, 'D-155 Resham Bel', 'Sleeves', 500, 75, 'Cancelled', 14],
    ['cu4', 5, 'D-160 Cut Work', 'Shirt', 450, 130, 'Pending', 18],
    ['cu5', 2, 'D-163 Kora Dabka', 'Front + back', 150, 380, 'Pending', 20],
  ];
  const orders: Order[] = list.map(([customerId, ago, design, garment, qty, rate, status, days], i) => ({
    id: `or${i + 1}`,
    orderNo: `ORD-${1001 + i}`,
    date: D(-ago),
    customerId,
    design,
    garment,
    qty,
    rate,
    deliveryDate: D(-ago + days),
    status,
  }));
  // daily production on the machines until each order is done (or partly done when in production)
  const production: Production[] = [];
  let pid = 0;
  orders.forEach((o, i) => {
    if (o.status === 'Pending' || o.status === 'Cancelled') return;
    let left = o.status === 'In Production' ? Math.round(o.qty * (0.35 + r() * 0.4)) : o.qty;
    let day = addDays(o.date, 2);
    const mach = ['m1', 'm2', 'm3', 'm4'][i % 4];
    while (left > 0) {
      const last = day >= D(-1);
      const q = last ? left : Math.min(left, 20 + Math.floor(r() * 45));
      production.push({ id: `pr${++pid}`, date: last ? D(-1) : day, machineId: r() < 0.25 ? ['m1', 'm2', 'm3', 'm4'][(i + 1) % 4] : mach, orderId: o.id, qty: q });
      left -= q;
      day = addDays(day, 1 + Math.floor(r() * 2));
    }
  });
  const receipts: Receipt[] = [
    { id: 'rc1', customerId: 'cu1', orderId: 'or1', date: D(-40), kind: 'PAYMENT', side: 'CREDIT', amount: 20000, method: 'Cash', note: 'Advance' },
    { id: 'rc2', customerId: 'cu1', orderId: 'or1', date: D(-25), kind: 'PAYMENT', side: 'CREDIT', amount: 34000, method: 'Online', reference: 'TID 55120' },
    { id: 'rc3', customerId: 'cu3', orderId: 'or2', date: D(-20), kind: 'PAYMENT', side: 'CREDIT', amount: 52000, method: 'Cheque', reference: 'CHQ 004417' },
    { id: 'rc4', customerId: 'cu2', orderId: 'or3', date: D(-12), kind: 'PAYMENT', side: 'CREDIT', amount: 40000, method: 'Online', reference: 'TID 57302' },
    { id: 'rc5', customerId: 'cu4', orderId: 'or4', date: D(-6), kind: 'PAYMENT', side: 'CREDIT', amount: 30000, method: 'Cash' },
    { id: 'rc6', customerId: 'cu1', orderId: 'or5', date: D(-21), kind: 'PAYMENT', side: 'CREDIT', amount: 50000, method: 'Cash', note: 'Advance' },
    { id: 'rc7', customerId: 'cu5', orderId: 'or6', date: D(-17), kind: 'PAYMENT', side: 'CREDIT', amount: 15000, method: 'Online', reference: 'TID 56781', note: 'Advance' },
    { id: 'rc8', customerId: 'cu2', date: D(-12), kind: 'ADJUSTMENT', side: 'CREDIT', amount: 1000, note: 'Discount on ORD-1003' },
  ];
  return { customers, orders, production, receipts };
}

/** Sample operators with daily stitch production (per machine + shift) and attendance, made up,
 *  laid out like the PRODUCTION sheet: two operators per machine (day / night) and one helper. */
function buildStaffSeed(T: string): Pick<DB, 'employees' | 'stitches' | 'attendance' | 'advances' | 'payroll'> {
  const r = rng(2911); // separate random stream
  const slot = (machineId: string, shift: Shift) => ({ machineId, shift });
  const ops: [string, string, ReturnType<typeof slot> | null][] = [
    ['e1', 'HARIS', slot('m1', 'DAY')],
    ['e2', 'RAFEY', slot('m1', 'NIGHT')],
    ['e3', 'FARHAN', slot('m2', 'DAY')],
    ['e4', 'HASSAN', slot('m2', 'NIGHT')],
    ['e5', 'WAQAR', slot('m3', 'DAY')],
    ['e6', 'RAZA', slot('m3', 'NIGHT')],
    ['e7', 'ALI', slot('m4', 'DAY')],
    ['e8', 'FAHAD', slot('m4', 'NIGHT')],
    ['e9', 'SHAHID', null],
  ];
  const employees: Employee[] = ops.map(([id, name, sl]) => ({ id, name, role: sl ? 'Operator' : 'Helper', machineId: sl?.machineId, shift: sl?.shift, joinDate: '2025-08-01', active: true, payType: sl ? 'STITCH' : 'DAILY', payRate: sl ? 300 : 800 }));
  const designs = ['D-131 Mirror Neck', 'D-138 Bridal Kali', 'D-142 Gota Daman', 'D-150 Zari Phool', '1507 Jaal', 'Border 22'];
  const stitches: StitchEntry[] = [];
  const attendance: Attendance[] = [];
  const [y, m] = T.split('-').map(Number);
  let day = toISODate(new Date(y, m - 2, 1)); // first day of last month
  const end = addDays(T, -1);
  while (day <= end) {
    const onLeave = new Set(employees.filter(() => r() < 0.05).map((e) => e.id));
    const worked = new Set<string>();
    for (const [id, , sl] of ops) {
      if (!sl) continue;
      let who: string | null = id;
      if (onLeave.has(id)) who = !onLeave.has('e9') && !worked.has('e9') && r() < 0.6 ? 'e9' : null; // helper covers, or the machine stays off
      if (who && r() < 0.04) who = null; // machine off (repair / no work) — the "X" days in the sheet
      if (!who) continue;
      worked.add(who);
      const base = sl.shift === 'DAY' ? 300 : 330;
      stitches.push({ id: stitchId(day, sl.machineId, sl.shift), date: day, machineId: sl.machineId, shift: sl.shift, employeeId: who, design: designs[Math.floor(r() * designs.length)], stitches: (base + Math.floor(r() * 200)) * 1000 });
    }
    for (const e of employees) {
      const status = onLeave.has(e.id) ? 'LEAVE' : r() < 0.08 ? 'LATE' : 'PRESENT';
      attendance.push({ id: attendanceId(day, e.id), date: day, employeeId: e.id, status });
    }
    day = addDays(day, 1);
  }
  const advances: Advance[] = employees.flatMap((e, i) => [
    { id: `ad${i * 2 + 1}`, employeeId: e.id, date: addDays(T, -20 - i), amount: 5000 + i * 1000, method: 'Cash' },
    { id: `ad${i * 2 + 2}`, employeeId: e.id, date: addDays(T, -8 - (i % 5)), amount: 3000, method: 'Cash' },
  ]);
  return { employees, stitches, attendance, advances, payroll: [] };
}

/** Sample daily expenses (made up) from the start of last month up to yesterday. */
function buildExpenseSeed(T: string): Pick<DB, 'expenses'> {
  const [y, m] = T.split('-').map(Number);
  const expenses: Expense[] = [];
  let day = toISODate(new Date(y, m - 2, 1));
  let n = 0;
  const add = (category: string, description: string, amount: number) => expenses.push({ id: `ex${++n}`, date: day, category, description, amount });
  while (day < T) {
    const d = Number(day.slice(8));
    if (d === 2) add('Rent', 'Factory rent', 60000);
    if (d === 10) add('Electricity', 'Electricity bill', 48500);
    if (d % 6 === 3) add('Diesel / Generator', 'Generator diesel', 4500);
    if (d % 9 === 5) add('Transport', 'Loader rickshaw', 1800);
    if (d % 13 === 7) add('Machine Repair', 'Mechanic visit', 3500);
    if (d % 7 === 1) add('Tea / Food', 'Staff tea', 1500);
    day = addDays(day, 1);
  }
  return { expenses };
}
