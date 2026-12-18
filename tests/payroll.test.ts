// Payroll rules, checked against the factory's own salary sheet (one month, 31 days).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payFor, payrollMonth, salaryCost, unpaidBefore } from '../src/store/payroll';
import { monthProfit } from '../src/store/selectors';
import type { Advance, Attendance, AttendanceStatus, DB, Employee, PayType, PayrollEntry, StitchEntry } from '../src/types';

const M = '2026-10';
const day = (d: number, month = M) => `${month}-${String(d).padStart(2, '0')}`;
type PayDB = Pick<DB, 'employees' | 'stitches' | 'attendance' | 'advances' | 'payroll'>;
const empty = (): PayDB => ({ employees: [], stitches: [], attendance: [], advances: [], payroll: [] });

function person(db: PayDB, id: string, payType: PayType, payRate: number) {
  const e: Employee = { id, name: id.toUpperCase(), active: true, payType, payRate };
  db.employees.push(e);
  return e;
}
function shifts(db: PayDB, id: string, thousands: number[], month = M) {
  thousands.forEach((k, i) => db.stitches.push({ id: `${id}-${month}-${i}`, date: day((i % 31) + 1, month), machineId: 'm1', shift: i < 31 ? 'DAY' : 'NIGHT', employeeId: id, stitches: k * 1000 } as StitchEntry));
}
function marks(db: PayDB, id: string, present: number, off = 0, absent = 0, month = M) {
  const list: AttendanceStatus[] = [...Array(present).fill('PRESENT'), ...Array(off).fill('OFF'), ...Array(absent).fill('LEAVE')];
  list.forEach((status, i) => db.attendance.push({ id: `at-${id}-${month}-${i}`, date: day(i + 1, month), employeeId: id, status } as Attendance));
}
function advance(db: PayDB, id: string, amounts: number[], month = M) {
  amounts.forEach((amount, i) => db.advances.push({ id: `ad-${id}-${month}-${i}`, employeeId: id, date: day(i + 2, month), amount } as Advance));
}
function entry(db: PayDB, id: string, over: Partial<PayrollEntry>, month = M) {
  db.payroll.push({ id: `pay-${month}-${id}`, month, employeeId: id, paid: false, ...over });
}

test('Operator ALI: 12,347,000 stitches × Rs 400/lakh + 22 shifts of 4L × 100 + E-B 13,300 = 64,888; less 37,000 advances = 27,888', () => {
  const db = empty();
  person(db, 'ali', 'STITCH', 400);
  // 8 shifts over 4L, 14 shifts at 4.5–5L, 7 shifts under 4L = 12,347,000
  shifts(db, 'ali', [...Array(8).fill(420), ...Array(14).fill(470), ...Array(6).fill(350), 307]);
  marks(db, 'ali', 29);
  entry(db, 'ali', { extra: 13300 });
  advance(db, 'ali', [5000, 10000, 5000, 15000, 2000]); // date-wise, as in the ADV list
  const r = payFor(db, db.employees[0], M);
  assert.deepEqual([r.stitches, r.over4, r.band4, r.band45, r.band5], [12347000, 22, 8, 14, 0]);
  assert.deepEqual([r.base, r.bonus, r.extra, r.gross, r.advances, r.net], [49388, 2200, 13300, 64888, 37000, 27888]);
});

test('A shift of exactly 4 lakh earns the bonus but is not counted as "4+" (AHMED: 6 and 4 in the sheet)', () => {
  const db = empty();
  person(db, 'ahmed', 'STITCH', 300);
  shifts(db, 'ahmed', [307, 346, 345, 325, 437, 447, 307, 356, 370, 320, 345, 339, 390, 408, 401, 400, 356, 386, 400, 390, 326, 340, 334, 305]);
  const r = payFor(db, db.employees[0], M);
  assert.deepEqual([r.shifts, r.over4, r.band4, r.bonus], [24, 6, 4, 600]);
});

test('Helper: (present + paid off) × rate + bonus; absent days are not paid (ABDULLAH 25,000 → 13,000)', () => {
  const db = empty();
  person(db, 'abdullah', 'DAILY', 700);
  marks(db, 'abdullah', 29, 1, 1);
  entry(db, 'abdullah', { bonus: 4000 });
  advance(db, 'abdullah', [2000, 10000]);
  const r = payFor(db, db.employees[0], M);
  assert.deepEqual([r.present, r.off, r.leave, r.paidDays, r.base, r.gross, r.net], [29, 1, 1, 30, 21000, 25000, 13000]);
  // LATE is a day worked
  db.attendance[0].status = 'LATE';
  assert.equal(payFor(db, db.employees[0], M).gross, 25000);
});

test('Advances more than pay: ASAD −2,000 carries into next month', () => {
  const db = empty();
  person(db, 'asad', 'DAILY', 800);
  marks(db, 'asad', 27);
  entry(db, 'asad', { bonus: 2000, extra: 1400, paid: true, paidAmount: 0 });
  advance(db, 'asad', [9000, 2000, 10000, 6000]);
  const oct = payFor(db, db.employees[0], M);
  assert.deepEqual([oct.gross, oct.advances, oct.net, oct.changedAfterPaid], [25000, 27000, -2000, false]);
  marks(db, 'asad', 30, 0, 0, '2026-11');
  const nov = payFor(db, db.employees[0], '2026-11');
  assert.deepEqual([nov.gross, nov.broughtForward, nov.net], [24000, -2000, 22000]);
  // a positive month does not carry on
  marks(db, 'asad', 26, 0, 0, '2026-12');
  assert.equal(payFor(db, db.employees[0], '2026-12').broughtForward, 0);
  // November not paid yet -> listed as unpaid before December
  assert.deepEqual(unpaidBefore(db, '2026-12').map((x) => [x.month, x.net]), [['2026-11', 22000]]);
});

test('Fixed salary, and advances belong to the person, not the name', () => {
  const db = empty();
  person(db, 'ahmed', 'STITCH', 300);
  const office = person(db, 'ahmed-office', 'FIXED', 30000);
  shifts(db, 'ahmed', [433]);
  advance(db, 'ahmed-office', [3000, 4000, 7000]);
  const r = payFor(db, office, M);
  assert.deepEqual([r.gross, r.advances, r.net], [30000, 14000, 16000]);
  assert.equal(payFor(db, db.employees[0], M).advances, 0); // the sheet deducted 14,000 from both AHMEDs
});

test('Marked paid, then the figures change: flagged', () => {
  const db = empty();
  person(db, 'raza', 'STITCH', 300);
  shifts(db, 'raza', [430, 410]);
  const r = payFor(db, db.employees[0], M);
  entry(db, 'raza', { paid: true, paidDate: day(31), paidAmount: r.net, rate: 300 });
  assert.equal(payFor(db, db.employees[0], M).changedAfterPaid, false);
  shifts(db, 'raza', [430, 410, 380]);
  assert.equal(payFor(db, db.employees[0], M).changedAfterPaid, true);
  // the month's own rate wins over a later change of the usual rate
  db.employees[0].payRate = 350;
  assert.equal(payFor(db, db.employees[0], M).rate, 300);
});

test('The whole salary sheet adds up: gross 989,863 − advances 425,100 = 564,763, and goes into Monthly Profit', () => {
  const db = empty();
  // [name, type, rate, stitches or present, off, bonus, extra, advances]  (bonus typed as in the sheet)
  const sheet: [string, PayType, number, number, number, number, number, number][] = [
    ['ali', 'STITCH', 400, 12347000, 0, 2200, 13300, 37000], ['mumtaz', 'STITCH', 400, 12792000, 0, 1600, 12000, 37000],
    ['rafey', 'STITCH', 300, 15782000, 0, 2800, 0, 31000], ['mubashir', 'STITCH', 300, 15002000, 0, 2800, 7000, 20000],
    ['fahad', 'STITCH', 300, 11667000, 0, 2400, 4000, 19500], ['raza', 'STITCH', 300, 12958000, 0, 2700, 7000, 20000],
    ['shahzad', 'STITCH', 320, 16710000, 0, 2800, 7000, 36000], ['abbas', 'STITCH', 300, 15676000, 0, 3000, 10000, 35000],
    ['ahmed', 'STITCH', 300, 8660000, 0, 600, 0, 14000],
    ['farhan', 'DAILY', 1000, 29, 0, 5000, 0, 0], ['faraz', 'DAILY', 1000, 29, 0, 5000, 0, 0], ['murtaza', 'DAILY', 800, 31, 0, 2000, 0, 11000],
    ['abdullah', 'DAILY', 700, 29, 1, 4000, 0, 12000], ['faizan', 'DAILY', 700, 30, 0, 4000, 0, 10000], ['asad', 'DAILY', 800, 27, 0, 2000, 1400, 27000],
    ['owais', 'DAILY', 700, 24, 0, 2000, 0, 9000], ['hassan', 'DAILY', 700, 30, 0, 5000, 0, 13000], ['rameez', 'DAILY', 700, 27, 0, 1500, 2000, 20600],
    ['yasir', 'DAILY', 700, 28, 0, 4000, 0, 13000], ['rauf', 'DAILY', 600, 27, 0, 0, 0, 0], ['bilal', 'DAILY', 600, 28, 0, 0, 0, 2000],
    ['ahsan', 'DAILY', 700, 27, 0, 4000, 0, 12000], ['hasan', 'DAILY', 700, 17, 0, 1000, 0, 7000],
    ['saqib', 'FIXED', 35000, 0, 0, 0, 0, 0], ['ahmed-office', 'FIXED', 30000, 0, 0, 0, 0, 14000], ['monib', 'FIXED', 50000, 0, 0, 0, 0, 0],
    ['pervez', 'FIXED', 40000, 0, 0, 0, 0, 15000], ['nazeer', 'FIXED', 31000, 0, 0, 0, 0, 10000],
  ];
  for (const [id, type, rate, work, off, bonus, extra, adv] of sheet) {
    person(db, id, type, rate);
    if (type === 'STITCH') db.stitches.push({ id: `s-${id}`, date: day(1), machineId: 'm1', shift: 'DAY', employeeId: id, stitches: work });
    if (type === 'DAILY') marks(db, id, work, off);
    entry(db, id, { bonus, extra: extra || undefined });
    if (adv) advance(db, id, [adv]);
  }
  const rows = payrollMonth(db, M);
  const t = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  assert.deepEqual([t((r) => r.gross), t((r) => r.advances), t((r) => r.net)], [989863, 425100, 564763]);
  const want: Record<string, number> = { mumtaz: 27768, rafey: 19146, mubashir: 34806, fahad: 21901, raza: 28574, shahzad: 27272, abbas: 25028, ahmed: 12580, murtaza: 15800, faizan: 15000, asad: -2000, owais: 9800, rameez: 1800, yasir: 10600, rauf: 16200, bilal: 14800, ahsan: 10900, hasan: 5900, pervez: 25000, nazeer: 21000 };
  for (const [id, net] of Object.entries(want)) assert.equal(rows.find((r) => r.id === id)!.net, net, id);
  assert.equal(salaryCost(db, M), 989863);
  const p = monthProfit({ orders: [], moves: [], rates: [], items: [], expenses: [], ...db }, M);
  assert.deepEqual(p.lines.find((l) => l.key === 'salaries')!.amount, 989863);
  assert.equal(p.costs, 989863);
});

test('Fixed salary is not charged to months before staff records start, or before joining', () => {
  const db = empty();
  person(db, 'saqib', 'FIXED', 35000);
  const late = person(db, 'monib', 'FIXED', 50000);
  late.joinDate = '2026-11-15';
  advance(db, 'saqib', [1000]); // first staff record: October
  assert.deepEqual(payrollMonth(db, '2026-09').length, 0);
  assert.deepEqual(payrollMonth(db, M).map((r) => r.id), ['saqib']);
  assert.deepEqual(payrollMonth(db, '2026-11').map((r) => r.id), ['saqib', 'monib']);
  assert.equal(salaryCost(db, '2026-11'), 85000);
});

test('A shift with no operator counts for the machine but pays no stitch wages', () => {
  const db = empty();
  person(db, 'ali', 'STITCH', 400);
  shifts(db, 'ali', [450]);
  db.stitches.push({ id: 'x', date: day(2), machineId: 'm1', shift: 'DAY', stitches: 400000 } as StitchEntry);
  assert.equal(payFor(db, db.employees[0], M).stitches, 450000);
  assert.equal(salaryCost(db, M), 1800 + 100);
});

test('Bonus rules: each shift earns only its highest rule; no rules = no bonus; not set = 4 lakh → 100', async () => {
  const { readBonusRules } = await import('../src/components/staffForms.tsx');
  const db = empty();
  const tiered = person(db, 'tiered', 'STITCH', 300);
  tiered.bonusRules = [{ min: 500_000, bonus: 150 }, { min: 300_000, bonus: 70 }, { min: 450_000, bonus: 100 }]; // any order
  const none = person(db, 'none', 'STITCH', 300);
  none.bonusRules = [];
  person(db, 'usual', 'STITCH', 300);
  // 299k (nothing), 300k (70), 449k (70), 450k (100), 520k (150 — not 70 + 100 + 150)
  for (const id of ['tiered', 'none', 'usual']) shifts(db, id, [299, 300, 449, 450, 520]);
  const t = payFor(db, tiered, M);
  assert.equal(t.bonus, 70 + 70 + 100 + 150);
  assert.equal(t.over4, 4);
  assert.deepEqual(t.bonusTiers, [{ min: 300_000, bonus: 70, shifts: 2 }, { min: 450_000, bonus: 100, shifts: 1 }, { min: 500_000, bonus: 150, shifts: 1 }]);
  assert.equal(payFor(db, none, M).bonus, 0);
  const u = payFor(db, db.employees[2], M);
  assert.equal(u.bonus, 300); // 449k, 450k and 520k reach 4 lakh → Rs 100 each, as before
  // a typed bonus for the month still wins
  entry(db, 'tiered', { bonus: 999 });
  assert.equal(payFor(db, tiered, M).bonus, 999);
  // the form's checks
  assert.deepEqual(readBonusRules([{ min: 500000, bonus: 150 }, { min: '', bonus: '' }, { min: 400000, bonus: 80 }]), [{ min: 400000, bonus: 80 }, { min: 500000, bonus: 150 }]);
  assert.match(readBonusRules([{ min: 400000, bonus: '' }]) as string, /bonus amount/);
  assert.match(readBonusRules([{ min: 400000, bonus: 80 }, { min: 400000, bonus: 90 }]) as string, /twice/);
  // helpers earn no stitch bonus whatever is stored
  const h = person(db, 'helper', 'DAILY', 800);
  h.bonusRules = [{ min: 1, bonus: 50 }];
  shifts(db, 'helper', [500]);
  assert.equal(payFor(db, h, M).bonus, 0);
});

test('Advances: a name-first line with ADV 0 counts as Rs 0 and is not counted as an advance', () => {
  const db = empty();
  const e = person(db, 'zero', 'FIXED', 20000);
  advance(db, 'zero', [0, 1500, 0]);
  const r = payFor(db, e, M);
  assert.deepEqual([r.advances, r.advanceCount, r.net], [1500, 1, 18500]);
});
