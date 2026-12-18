// Monthly pay, worked out the same way as the factory's salary sheet:
//   Operators (STITCH)  stitches ÷ 100,000 × rate per lakh + bonus + extra bonus (E-B)
//                       bonus = per shift, by the operator's own bonus rules (each shift earns the bonus
//                       of the highest rule it reaches; no rules set = 4 lakh → Rs 100), unless typed
//   Helpers   (DAILY)   (present + paid off days) × rate per day + bonus + bonus-2
//   Fixed     (FIXED)   monthly salary + bonus + extra
//   Net payable = gross − advances of the month − anything still owed from an earlier month
//   (when advances were more than the salary, the minus carries into the next month).
// Advances are linked to the person, not typed by name, so two people with similar names never mix.

import type { BonusRule, DB, Employee, PayType, PayrollEntry } from '../types';

export const PAY_TYPE_LABEL: Record<PayType, string> = { STITCH: 'Per stitch (operator)', DAILY: 'Per day (helper / cropping)', FIXED: 'Fixed monthly salary' };
export const RATE_UNIT: Record<PayType, string> = { STITCH: 'per lakh stitches', DAILY: 'per day', FIXED: 'per month' };
export const LAKH = 100_000;
/** Daily stitch milestones tracked like the sheet: 4 lakh or more, then 4+ / 4.5 / 5 */
export const STITCH_BONUS = { from: 400_000, perShift: 100 };
/** Operators with no rules of their own (everyone before rules could be set) */
export const DEFAULT_BONUS_RULES: BonusRule[] = [{ min: STITCH_BONUS.from, bonus: STITCH_BONUS.perShift }];

/** The operator's bonus rules, lowest first (only operators earn a stitch bonus) */
export function bonusRulesOf(e: Pick<Employee, 'payType' | 'bonusRules'>): BonusRule[] {
  if (e.payType !== 'STITCH') return [];
  return (e.bonusRules ?? DEFAULT_BONUS_RULES)
    .filter((r) => Number.isFinite(r?.min) && Number.isFinite(r?.bonus) && r.min > 0 && r.bonus > 0)
    .sort((a, b) => a.min - b.min);
}

/** The one rule a shift earns: the highest `min` it reaches (never two rules for one shift) */
export function shiftBonus(rules: BonusRule[], stitches: number): BonusRule | undefined {
  let hit: BonusRule | undefined;
  for (const r of rules) if (stitches >= r.min) hit = r;
  return hit;
}

/** "4 lakh → Rs 100 · 5 lakh → Rs 150" */
export const lakhText = (n: number) => `${Number((n / LAKH).toFixed(2))} lakh`;
export function bonusRulesText(rules: BonusRule[]) {
  return rules.length ? rules.map((r) => `${lakhText(r.min)} → Rs ${r.bonus.toLocaleString('en-US')}`).join(' · ') : 'No stitch bonus';
}

export const payrollId = (month: string, employeeId: string) => `pay-${month}-${employeeId}`;

type PayDB = Pick<DB, 'employees' | 'stitches' | 'attendance'> & { advances?: DB['advances']; payroll?: DB['payroll'] };

export interface PayRow {
  id: string; // employee id
  employee: Employee;
  payType?: PayType;
  entry?: PayrollEntry;
  // attendance
  present: number; // present + late
  late: number;
  off: number; // approved paid off days
  leave: number; // absent, not paid
  paidDays: number;
  // stitches
  stitches: number;
  shifts: number;
  over4: number; // shifts that earned a stitch bonus
  /** the bonus rules reached this month: how many shifts earned each one (highest rule per shift) */
  bonusTiers: { min: number; bonus: number; shifts: number }[];
  band4: number; // more than 4 lakh, under 4.5 lakh
  band45: number; // 4.5 lakh to under 5 lakh
  band5: number; // 5 lakh or more
  // money
  rate: number;
  base: number; // stitch pay / day pay / fixed salary
  autoBonus: number;
  bonus: number;
  extra: number;
  gross: number;
  advances: number;
  advanceCount: number;
  broughtForward: number; // 0 or negative: advances not yet recovered from earlier months
  net: number; // can be negative (carries into next month)
  paid: boolean;
  /** marked paid, but the figures changed afterwards */
  changedAfterPaid: boolean;
}

const r0 = (n: number) => Math.round(n);

/** First month that has any staff record — the pay sheet starts there */
function firstStaffMonth(db: PayDB) {
  let first = '';
  const see = (m: string) => (!first || m < first) && (first = m);
  for (const x of [...db.stitches, ...db.attendance, ...(db.advances ?? [])]) see(x.date.slice(0, 7));
  for (const p of db.payroll ?? []) see(p.month);
  return first;
}

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Pay of every person for one month: anyone with records that month, plus active staff (fixed salary
 *  and the like) for months from the first staff record up to this month, not before they joined. */
export function payrollMonth(db: PayDB, month: string): PayRow[] {
  const inMonth = (d: string) => d.slice(0, 7) === month;
  const first = firstStaffMonth(db);
  const open = !!first && month >= first && month <= thisMonth();
  const list = db.employees.filter(
    (e) =>
      (e.active && open && (!e.joinDate || e.joinDate.slice(0, 7) <= month)) ||
      db.stitches.some((s) => s.employeeId === e.id && inMonth(s.date)) ||
      db.attendance.some((a) => a.employeeId === e.id && inMonth(a.date)) ||
      (db.advances ?? []).some((a) => a.employeeId === e.id && inMonth(a.date)) ||
      (db.payroll ?? []).some((p) => p.employeeId === e.id && p.month === month),
  );
  return list.map((e) => payFor(db, e, month));
}

/** Months (YYYY-MM) before `month` in which this person has any record */
function earlierMonths(db: PayDB, employeeId: string, month: string) {
  const set = new Set<string>();
  for (const s of db.stitches) if (s.employeeId === employeeId) set.add(s.date.slice(0, 7));
  for (const a of db.attendance) if (a.employeeId === employeeId) set.add(a.date.slice(0, 7));
  for (const a of db.advances ?? []) if (a.employeeId === employeeId) set.add(a.date.slice(0, 7));
  for (const p of db.payroll ?? []) if (p.employeeId === employeeId) set.add(p.month);
  return [...set].filter((m) => m < month).sort();
}

export function payFor(db: PayDB, e: Employee, month: string): PayRow {
  let carry = 0;
  for (const m of earlierMonths(db, e.id, month)) carry = Math.min(0, monthOnly(db, e, m, carry).net);
  return monthOnly(db, e, month, carry);
}

function monthOnly(db: PayDB, e: Employee, month: string, broughtForward: number): PayRow {
  const inMonth = (d: string) => d.slice(0, 7) === month;
  const entry = (db.payroll ?? []).find((p) => p.employeeId === e.id && p.month === month);
  const row = { present: 0, late: 0, off: 0, leave: 0, stitches: 0, shifts: 0, over4: 0, band4: 0, band45: 0, band5: 0 };
  for (const a of db.attendance) {
    if (a.employeeId !== e.id || !inMonth(a.date)) continue;
    if (a.status === 'PRESENT') row.present++;
    else if (a.status === 'LATE') (row.present++, row.late++);
    else if (a.status === 'OFF') row.off++;
    else row.leave++;
  }
  const rules = bonusRulesOf(e);
  const tiers = new Map<BonusRule, number>();
  for (const s of db.stitches) {
    if (s.employeeId !== e.id || !inMonth(s.date)) continue;
    row.stitches += s.stitches;
    row.shifts++;
    const hit = shiftBonus(rules, s.stitches);
    if (hit) {
      row.over4++;
      tiers.set(hit, (tiers.get(hit) ?? 0) + 1);
    }
    if (s.stitches >= 500_000) row.band5++;
    else if (s.stitches >= 450_000) row.band45++;
    else if (s.stitches > STITCH_BONUS.from) row.band4++; // exactly 4 lakh earns the bonus but is not "4+", as in the sheet
  }
  const adv = (db.advances ?? []).filter((a) => a.employeeId === e.id && inMonth(a.date) && a.amount > 0); // a name waiting for its ADV counts as 0
  const advances = adv.reduce((s, a) => s + a.amount, 0);

  const payType = e.payType;
  const rate = entry?.rate ?? e.payRate ?? 0;
  const paidDays = row.present + row.off;
  const base = payType === 'STITCH' ? r0((row.stitches / LAKH) * rate) : payType === 'DAILY' ? r0(paidDays * rate) : payType === 'FIXED' ? r0(rate) : 0;
  const bonusTiers = rules.filter((r) => tiers.has(r)).map((r) => ({ min: r.min, bonus: r.bonus, shifts: tiers.get(r)! }));
  const autoBonus = payType === 'STITCH' ? bonusTiers.reduce((s, t) => s + t.shifts * t.bonus, 0) : 0;
  const bonus = entry?.bonus ?? autoBonus;
  const extra = entry?.extra ?? 0;
  const gross = payType ? base + bonus + extra : 0;
  const net = gross - advances + broughtForward;
  return {
    id: e.id,
    employee: e,
    payType,
    entry,
    ...row,
    bonusTiers,
    paidDays,
    rate,
    base,
    autoBonus,
    bonus,
    extra,
    gross,
    advances,
    advanceCount: adv.length,
    broughtForward,
    net,
    paid: !!entry?.paid,
    changedAfterPaid: !!entry?.paid && entry.paidAmount !== undefined && entry.paidAmount !== Math.max(0, net),
  };
}

/** Total gross pay of the month — the salary cost in Monthly Profit */
export function salaryCost(db: PayDB, month: string) {
  return payrollMonth(db, month).reduce((s, r) => s + r.gross, 0);
}

/** Pay not yet given from months before `month` (positive nets that are not marked paid) */
export function unpaidBefore(db: PayDB, month: string) {
  const months = new Set<string>();
  for (const x of [...db.stitches, ...db.attendance, ...(db.advances ?? [])]) if (x.date.slice(0, 7) < month) months.add(x.date.slice(0, 7));
  for (const p of db.payroll ?? []) if (p.month < month) months.add(p.month);
  const out: { month: string; employee: Employee; net: number }[] = [];
  for (const m of [...months].sort())
    for (const r of payrollMonth(db, m)) if (!r.paid && r.net > 0 && r.payType) out.push({ month: m, employee: r.employee, net: r.net });
  return out;
}

export function rateText(payType: PayType | undefined, rate: number) {
  if (!payType) return '';
  return `Rs ${rate.toLocaleString('en-US')} ${RATE_UNIT[payType]}`;
}
