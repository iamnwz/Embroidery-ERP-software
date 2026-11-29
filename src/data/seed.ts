// SAMPLE data for showing the software. All quantities, rates and balances are made up —
// they are NOT the factory's real figures. Settings → "Clear sample data" removes them before
// real records are entered. Movement dates are relative to today so the screens look current.

import type { Attendance, Category, Company, CompanyEntry, Customer, DB, Employee, Expense, Item, Machine, Move, Order, Production, Rate, Receipt, Shift, StitchEntry } from '../types';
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

export function buildSeed(factoryName = 'AL HABIB EMBROIDERY'): DB {
  const r = rng(2611);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const T = toISODate(new Date());
  const D = (off: number) => addDays(T, off);
  const year = T.slice(0, 4);

  // ---------- categories ----------
  const categories: Category[] = [
    { id: 'seq', name: 'SEQ', fields: ['size', 'type', 'code', 'gaz'], groups: [], sort: 1 },
    { id: 'zari', name: 'ZARI', fields: ['name', 'description'], groups: [], unit: 'Cone', sort: 2 },
    { id: 'thread', name: 'THREAD', fields: ['type', 'description', 'code'], groups: [], unit: 'Cone', sort: 3 },
    { id: 'parts', name: 'PARTS', fields: ['group', 'name', 'description'], groups: ['HEAD PART', 'ELECTRONICS', 'SEQ PARTS', 'BEARING'], unit: 'Pcs', sort: 4 },
  ];

  // ---------- companies ----------
  const companyNames = ['ARSHAD', 'CANDLE', 'RAFIQ', 'BILAL', 'AKIF', 'AMIR', 'FAHAD'];
  const companies: Company[] = companyNames.map((name, i) => ({
    id: `co${i + 1}`,
    name,
    openingBalance: i === 0 ? 25000 : i === 3 ? 8000 : 0, // sample opening balances
    openingDate: i === 0 || i === 3 ? D(-60) : undefined,
  }));
  const co = (name: string) => companies.find((c) => c.name === name)!.id;

  // ---------- machines (m5/m6 are older ones kept switched off) ----------
  const machines: Machine[] = [
    { id: 'm1', name: '1ST', active: true },
    { id: 'm2', name: '2ND', active: true },
    { id: 'm3', name: '3RD', active: true },
    { id: 'm4', name: '4TH', active: true },
    { id: 'm5', name: 'Machine 5 (old)', active: false },
    { id: 'm6', name: 'Machine 6 (old)', active: false },
  ];
  const activeMachines = machines.filter((m) => m.active).map((m) => m.id);

  // ---------- items ----------
  // [id, category, fields, opening qty, opening rate, low-stock level, usual company]
  type Row = [string, string, Partial<Item>, number, number, number, string];
  const rows: Row[] = [
    ['seq1', 'seq', { size: '3MM', type: 'PLANE', code: '301' }, 120, 52, 40, 'ARSHAD'],
    ['seq2', 'seq', { size: '3MM', type: 'CUP', code: '322' }, 80, 54, 30, 'ARSHAD'],
    ['seq3', 'seq', { size: '5MM', type: 'PLANE', code: '357' }, 60, 58, 25, 'CANDLE'],
    ['seq4', 'seq', { size: '3MM', type: 'MATE', code: '304' }, 45, 56, 20, 'CANDLE'],
    ['seq5', 'seq', { size: '7MM', type: 'COLOR', code: '451' }, 30, 65, 15, 'ARSHAD'],
    ['seq6', 'seq', { size: '9MM', type: 'PLANE', code: '419' }, 20, 70, 15, 'RAFIQ'],
    ['seq7', 'seq', { size: '5MM', type: 'CUP', code: '322' }, 40, 60, 20, 'CANDLE'],
    ['z1', 'zari', { name: '1507', description: 'GOLD' }, 40, 610, 15, 'BILAL'],
    ['z2', 'zari', { name: '1502', description: 'GOLD' }, 35, 600, 15, 'BILAL'],
    ['z3', 'zari', { name: '7616', description: 'ANTIQUE' }, 20, 650, 10, 'AKIF'],
    ['z4', 'zari', { name: 'SILVER', description: 'FINE' }, 25, 640, 10, 'BILAL'],
    ['z5', 'zari', { name: 'NYLON', description: 'CLEAR' }, 30, 220, 10, 'AKIF'],
    ['z6', 'zari', { name: 'BOBIN', description: 'WHITE' }, 50, 180, 20, 'AKIF'],
    ['z7', 'zari', { name: 'DORI', description: 'GOLD' }, 18, 300, 8, 'AMIR'],
    ['z8', 'zari', { name: 'BATLA', description: 'GOLD' }, 12, 450, 6, 'AMIR'],
    ['z9', 'zari', { name: 'MATCHING', description: 'MIXED' }, 22, 250, 10, 'AMIR'],
    ['t1', 'thread', { type: 'BOBIN', description: 'WHITE 3000Y' }, 60, 170, 25, 'FAHAD'],
    ['t2', 'thread', { type: 'NYLON', description: '100Y' }, 40, 95, 15, 'FAHAD'],
    ['t3', 'thread', { type: 'VISCOUS', description: '5000Y', code: 'RED 1102' }, 35, 380, 12, 'FAHAD'],
    ['t4', 'thread', { type: 'POLYESTER', description: '10000Y', code: 'BLACK' }, 25, 420, 10, 'RAFIQ'],
    ['t5', 'thread', { type: 'DORI', description: '3000Y' }, 20, 260, 8, 'RAFIQ'],
    ['p1', 'parts', { group: 'HEAD PART', name: 'Driving Liver' }, 6, 1800, 2, 'AMIR'],
    ['p2', 'parts', { group: 'HEAD PART', name: 'Half Gear' }, 10, 650, 3, 'AMIR'],
    ['p3', 'parts', { group: 'HEAD PART', name: 'Full Gear' }, 8, 900, 3, 'AMIR'],
    ['p4', 'parts', { group: 'HEAD PART', name: 'Sound Liver' }, 5, 1200, 2, 'AMIR'],
    ['p5', 'parts', { group: 'HEAD PART', name: 'Main Cam' }, 3, 4500, 1, 'AMIR'],
    ['p6', 'parts', { group: 'ELECTRONICS', name: 'Signal Card' }, 2, 8500, 1, 'FAHAD'],
    ['p7', 'parts', { group: 'ELECTRONICS', name: 'Head P.C Card' }, 2, 12000, 1, 'FAHAD'],
    ['p8', 'parts', { group: 'ELECTRONICS', name: 'Sequence Card' }, 1, 15000, 1, 'FAHAD'],
    ['p9', 'parts', { group: 'SEQ PARTS', name: 'Twin Cutter' }, 4, 3200, 2, 'AMIR'],
    ['p10', 'parts', { group: 'SEQ PARTS', name: 'Fork L' }, 6, 750, 2, 'AMIR'],
    ['p11', 'parts', { group: 'BEARING', name: 'Bearing', description: '6201' }, 20, 180, 6, 'AMIR'],
    ['p12', 'parts', { group: 'BEARING', name: 'Bearing', description: '608' }, 24, 120, 6, 'AMIR'],
  ];
  const items: Item[] = rows.map(([id, categoryId, f, openingQty, openingRate, minQty, company]) => ({
    id,
    categoryId,
    ...f,
    unit: categories.find((c) => c.id === categoryId)!.unit,
    companyId: co(company),
    openingQty,
    openingRate,
    minQty,
    active: true,
  }));

  // ---------- rate list (with history) ----------
  const rateDates = [`${year}-07-30`, `${year}-09-15`, `${year}-11-01`].filter((d) => d <= T);
  const rates: Rate[] = [];
  let rid = 0;
  for (const it of items) {
    const company = it.companyId!;
    const base = it.openingRate ?? 100;
    rateDates.forEach((d, k) => {
      if (it.categoryId === 'parts' && k === 0) return; // parts have fewer rate changes
      const rate = Math.round(base * (1 + 0.04 * k));
      rates.push({ id: `r${++rid}`, itemId: it.id, companyId: company, rate, effectiveDate: d, gaz: it.categoryId === 'seq' ? '20' : undefined });
    });
  }
  // a second company quoting a different rate for the same SEQ items
  for (const id of ['seq1', 'seq2']) {
    const it = items.find((x) => x.id === id)!;
    rates.push({ id: `r${++rid}`, itemId: id, companyId: co('CANDLE'), rate: Math.round((it.openingRate ?? 50) * 1.06), effectiveDate: rateDates[rateDates.length - 1] ?? T, gaz: '20' });
  }
  const rateOn = (itemId: string, companyId: string, date: string) =>
    rates.filter((x) => x.itemId === itemId && x.companyId === companyId && x.effectiveDate <= date).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]?.rate ??
    items.find((i) => i.id === itemId)!.openingRate!;

  // ---------- stock movements ----------
  const moves: Move[] = [];
  let mid = 0;
  const id = () => `mv${++mid}`;
  // purchases (Stock IN): a few bills with several lines each
  const bills: [number, string, [string, number][]][] = [
    [-48, 'ARSHAD', [['seq1', 100], ['seq2', 60], ['seq5', 20]]],
    [-44, 'BILAL', [['z1', 20], ['z2', 20], ['z4', 10]]],
    [-40, 'CANDLE', [['seq3', 50], ['seq4', 40], ['seq7', 30]]],
    [-35, 'FAHAD', [['t1', 40], ['t2', 25], ['t3', 20]]],
    [-30, 'AMIR', [['p2', 6], ['p11', 12], ['z7', 10]]],
    [-24, 'ARSHAD', [['seq1', 80], ['seq2', 40]]],
    [-20, 'AKIF', [['z5', 20], ['z6', 30], ['z3', 10]]],
    [-15, 'RAFIQ', [['seq6', 25], ['t4', 15], ['t5', 12]]],
    [-11, 'CANDLE', [['seq3', 40], ['seq1', 30]]],
    [-6, 'BILAL', [['z1', 15], ['z4', 8]]],
    [-3, 'FAHAD', [['p6', 1], ['t1', 20]]],
    [-1, 'ARSHAD', [['seq5', 15], ['seq1', 50]]],
  ];
  bills.forEach(([off, company, lines], b) => {
    const date = D(off);
    for (const [itemId, qty] of lines) {
      moves.push({ id: id(), date, kind: 'IN', itemId, qty, companyId: co(company), billNo: String(3100 + b * 7), rate: rateOn(itemId, co(company), date) });
    }
  });
  // issues to machines (Stock OUT)
  const outItems = ['seq1', 'seq1', 'seq2', 'seq3', 'seq4', 'seq5', 'seq7', 'z1', 'z1', 'z2', 'z4', 'z5', 'z6', 'z6', 't1', 't1', 't2', 't3', 'p2', 'p10', 'p11'];
  for (let k = 0; k < 46; k++) {
    const itemId = pick(outItems);
    const it = items.find((i) => i.id === itemId)!;
    const qty = it.categoryId === 'parts' ? 1 : it.categoryId === 'seq' ? Math.round(5 + r() * 20) : Math.round(2 + r() * 6);
    moves.push({ id: id(), date: D(-46 + k), kind: 'OUT', itemId, qty, machineId: pick(activeMachines), note: k % 7 === 0 ? 'Bridal order' : undefined });
  }
  // one return to a company and one stock correction (example of EMPTY / short count)
  moves.push({ id: id(), date: D(-9), kind: 'RETURN', itemId: 'seq3', qty: 5, companyId: co('CANDLE'), billNo: 'R-1', rate: rateOn('seq3', co('CANDLE'), D(-40)), note: 'Wrong colour, sent back' });
  moves.push({ id: id(), date: D(-4), kind: 'ADJ', itemId: 'z6', qty: -2, note: 'EMPTY cones found while counting' });
  moves.sort((a, b) => a.date.localeCompare(b.date));

  // keep sample stock realistic: never below zero, and a few items low on purpose
  for (const it of items) {
    let bal = it.openingQty;
    let min = bal;
    for (const m of moves) if (m.itemId === it.id) {
      bal += m.kind === 'IN' || m.kind === 'ADJ' ? m.qty : -m.qty;
      min = Math.min(min, bal);
    }
    if (min < 0) it.openingQty += -min + Math.round((it.minQty ?? 5) * 1.5);
  }
  for (const [itemId, target] of [['seq6', 8], ['z8', 4], ['p8', 0], ['t5', 6]] as [string, number][]) {
    const it = items.find((i) => i.id === itemId)!;
    let bal = it.openingQty;
    for (const m of moves) if (m.itemId === itemId) bal += m.kind === 'IN' || m.kind === 'ADJ' ? m.qty : -m.qty;
    const used = bal - target;
    if (used > 0) moves.push({ id: id(), date: D(-2), kind: 'OUT', itemId, qty: used, machineId: 'm2' });
  }

  // ---------- payments to companies ----------
  const entries: CompanyEntry[] = [
    { id: 'pay1', companyId: co('ARSHAD'), date: D(-45), kind: 'PAYMENT', side: 'DEBIT', amount: 20000, method: 'Cash' },
    { id: 'pay2', companyId: co('BILAL'), date: D(-38), kind: 'PAYMENT', side: 'DEBIT', amount: 30000, method: 'Online', reference: 'TID 88214' },
    { id: 'pay3', companyId: co('CANDLE'), date: D(-33), kind: 'PAYMENT', side: 'DEBIT', amount: 8000, method: 'Cash' },
    { id: 'pay4', companyId: co('FAHAD'), date: D(-25), kind: 'PAYMENT', side: 'DEBIT', amount: 12000, method: 'Online', reference: 'TID 90551' },
    { id: 'pay5', companyId: co('ARSHAD'), date: D(-18), kind: 'PAYMENT', side: 'DEBIT', amount: 10000, method: 'Online', reference: 'TID 91337' },
    { id: 'pay6', companyId: co('AMIR'), date: D(-12), kind: 'PAYMENT', side: 'DEBIT', amount: 9000, method: 'Cash' },
    { id: 'pay7', companyId: co('AKIF'), date: D(-8), kind: 'PAYMENT', side: 'DEBIT', amount: 6000, method: 'Cash' },
    { id: 'pay8', companyId: co('BILAL'), date: D(-2), kind: 'PAYMENT', side: 'DEBIT', amount: 10000, method: 'Online', reference: 'TID 93102' },
    { id: 'adj1', companyId: co('RAFIQ'), date: D(-14), kind: 'ADJUSTMENT', side: 'DEBIT', amount: 500, note: 'Discount on bill 3149' },
  ];

  return { settings: { factoryName, isSample: true }, categories, companies, machines, items, rates, moves, entries, ...buildOrderSeed(T), ...buildStaffSeed(T), ...buildExpenseSeed(T) };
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
function buildStaffSeed(T: string): Pick<DB, 'employees' | 'stitches' | 'attendance'> {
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
  const employees: Employee[] = ops.map(([id, name, sl]) => ({ id, name, role: sl ? 'Operator' : 'Helper', machineId: sl?.machineId, shift: sl?.shift, joinDate: '2025-08-01', active: true }));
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
  return { employees, stitches, attendance };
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
