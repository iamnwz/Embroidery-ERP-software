// Month-end pay sheet (operators / helpers / fixed staff), the date-wise advance log and their forms.

import { useMemo, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { Field, FormButtons, Modal, NumInput, Select, Sheet, confirmAction, type Col } from './ui';
import { notify } from './ui/toast';
import { useStore } from '../store/store';
import { LAKH, PAY_TYPE_LABEL, RATE_UNIT, STITCH_BONUS, payFor, payrollId, payrollMonth, unpaidBefore, type PayRow } from '../store/payroll';
import { PAYMENT_METHODS } from '../config';
import { currentMonth, fmtDate, fmtMonth, fmtShort, money, num, today, uid } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { Advance, Employee, PayType, PayrollEntry } from '../types';

const dash = <span className="muted">—</span>;
const amt = (n: number) => (n ? num(n) : dash);

/** Save the month's pay row, keeping the rate used this month */
function savePay(db: ReturnType<typeof useStore.getState>, r: PayRow, month: string, patch: Partial<PayrollEntry>) {
  db.save('payroll', {
    id: r.entry?.id ?? payrollId(month, r.id),
    month,
    employeeId: r.id,
    rate: r.entry?.rate ?? r.rate,
    bonus: r.entry?.bonus,
    extra: r.entry?.extra,
    paid: r.entry?.paid ?? false,
    paidDate: r.entry?.paidDate,
    paidAmount: r.entry?.paidAmount,
    note: r.entry?.note,
    ...patch,
  });
}

function PaidBox({ r, month }: { r: PayRow; month: string }) {
  const db = useStore();
  const toggle = (ev: React.MouseEvent) => {
    ev.stopPropagation();
    if (!r.payType) return notify(`Set how ${r.employee.name} is paid first (Edit employee).`, 'error');
    if (r.paid) savePay(db, r, month, { paid: false, paidDate: undefined, paidAmount: undefined });
    else {
      savePay(db, r, month, { paid: true, paidDate: today(), paidAmount: Math.max(0, r.net) });
      notify(r.net > 0 ? `${r.employee.name}: ${money(r.net)} marked paid` : `${r.employee.name}: marked settled — ${money(-r.net)} carries to next month`);
    }
  };
  return (
    <span className="paid-cell">
      <button type="button" className={`paid-box ${r.paid ? 'on' : ''}`} onClick={toggle} aria-pressed={r.paid} aria-label={`${r.paid ? 'Paid' : 'Not paid'} — ${r.employee.name}`}>
        {r.paid && <Check size={13} strokeWidth={3} />}
      </button>
      {r.changedAfterPaid && (
        <span className="text-warn" title={`Marked paid as ${money(r.entry?.paidAmount ?? 0)}; the figures changed afterwards`}>
          <AlertTriangle size={14} />
        </span>
      )}
    </span>
  );
}

const netCell = (r: PayRow) => <span className={`strong ${r.net < 0 ? 'text-danger' : ''}`}>{num(r.net)}</span>;
const sum = (l: PayRow[], f: (r: PayRow) => number) => num(l.reduce((s, r) => s + f(r), 0));

/** The pay sheet of one month, in three blocks like the salary sheet */
export function PayrollView({ month, q, onOpen }: { month: string; q: (e: Employee) => boolean; onOpen: (employeeId: string) => void }) {
  const db = useStore();
  const [full, setFull] = useState(false);
  const rows = useMemo(() => payrollMonth(db, month), [db, month]).filter((r) => q(r.employee));
  const earlier = useMemo(() => unpaidBefore(db, month), [db, month]);
  const by = (t?: PayType) => rows.filter((r) => r.payType === t).sort((a, b) => b.gross - a.gross || a.employee.name.localeCompare(b.employee.name));

  const money3: Col<PayRow>[] = [
    { label: 'Gross', num: true, cell: (r) => <span className="strong">{num(r.gross)}</span>, total: (l) => sum(l, (r) => r.gross) },
    { label: 'Advances', num: true, cell: (r) => amt(r.advances), total: (l) => sum(l, (r) => r.advances) },
    { label: 'From before', num: true, cell: (r) => (r.broughtForward ? <span className="text-danger">{num(r.broughtForward)}</span> : dash), total: (l) => sum(l, (r) => r.broughtForward) },
    { label: 'Net payable', num: true, cell: netCell, total: (l) => <b>{sum(l, (r) => r.net)}</b> },
    { label: 'Paid', cell: (r) => <PaidBox r={r} month={month} /> },
  ];
  const name: Col<PayRow> = { label: 'Name', cell: (r) => <span className="strong nowrap">{r.employee.name}{r.employee.active ? '' : <span className="muted"> (left)</span>}</span> };

  const opCols: Col<PayRow>[] = [
    name,
    { label: 'Present', num: true, cell: (r) => num(r.present) },
    { label: 'Stitches', num: true, cell: (r) => num(r.stitches), total: (l) => sum(l, (r) => r.stitches) },
    { label: '4L+ shifts', num: true, cell: (r) => <span title={`4+ ${r.band4} · 4.5 ${r.band45} · 5 ${r.band5} (shifts over 4 lakh / 4.5–5 lakh / 5 lakh+)`}>{r.over4}<span className="muted small"> ({r.band4}·{r.band45}·{r.band5})</span></span> },
    { label: 'Rate / lakh', num: true, cell: (r) => num(r.rate) },
    { label: 'Stitch pay', num: true, cell: (r) => num(r.base), total: (l) => sum(l, (r) => r.base) },
    { label: 'Bonus', num: true, cell: (r) => amt(r.bonus), total: (l) => sum(l, (r) => r.bonus) },
    { label: 'Extra (E-B)', num: true, cell: (r) => amt(r.extra), total: (l) => sum(l, (r) => r.extra) },
    ...money3,
  ];
  const dayCols: Col<PayRow>[] = [
    name,
    { label: 'Present', num: true, cell: (r) => num(r.present), total: (l) => sum(l, (r) => r.present) },
    { label: 'Off (paid)', num: true, cell: (r) => amt(r.off) },
    { label: 'Absent', num: true, cell: (r) => (r.leave ? <span className="text-danger">{r.leave}</span> : dash) },
    { label: 'Rate / day', num: true, cell: (r) => num(r.rate) },
    { label: 'Day pay', num: true, cell: (r) => num(r.base), total: (l) => sum(l, (r) => r.base) },
    { label: 'Bonus', num: true, cell: (r) => amt(r.bonus), total: (l) => sum(l, (r) => r.bonus) },
    { label: 'Bonus-2', num: true, cell: (r) => amt(r.extra), total: (l) => sum(l, (r) => r.extra) },
    ...money3,
  ];
  const fixedCols: Col<PayRow>[] = [
    name,
    { label: 'Monthly salary', num: true, cell: (r) => num(r.base), total: (l) => sum(l, (r) => r.base) },
    { label: 'Bonus', num: true, cell: (r) => amt(r.bonus), total: (l) => sum(l, (r) => r.bonus) },
    { label: 'Extra', num: true, cell: (r) => amt(r.extra), total: (l) => sum(l, (r) => r.extra) },
    ...money3,
  ];

  /* the calm default: what was done, the rate, the pay, and what is left to hand over */
  const plus = (r: PayRow) => r.bonus + r.extra;
  const simple = (work: Col<PayRow>, rateLabel: string): Col<PayRow>[] => [
    name,
    work,
    { label: rateLabel, num: true, cell: (r) => num(r.rate) },
    { label: 'Bonus', num: true, cell: (r) => amt(plus(r)), total: (l) => sum(l, plus) },
    { label: 'Pay', num: true, cell: (r) => <span className="strong" title={plus(r) ? `${num(r.base)} + bonus ${num(plus(r))}` : undefined}>{num(r.gross)}</span>, total: (l) => sum(l, (r) => r.gross) },
    { label: 'Advances', num: true, cell: (r) => amt(r.advances), total: (l) => sum(l, (r) => r.advances) },
    { label: 'From before', num: true, cell: (r) => (r.broughtForward ? <span className="text-danger">{num(r.broughtForward)}</span> : dash), total: (l) => sum(l, (r) => r.broughtForward) },
    { label: 'To pay', num: true, cell: netCell, total: (l) => <b>{sum(l, (r) => r.net)}</b> },
    { label: 'Paid', cell: (r) => <PaidBox r={r} month={month} /> },
  ];
  const opSimple = simple({ label: 'Stitches', num: true, cell: (r) => <span title={r.over4 ? `${r.over4} shifts of 4 lakh or more` : undefined}>{num(r.stitches)}</span>, total: (l) => sum(l, (r) => r.stitches) }, 'Rate / lakh');
  const daySimple = simple({ label: 'Days paid', num: true, cell: (r) => <span title={`${r.present} present + ${r.off} off (paid)${r.leave ? `, ${r.leave} absent (not paid)` : ''}`}>{r.paidDays}{r.leave ? <span className="text-danger small"> ({r.leave} absent)</span> : null}</span> }, 'Rate / day');
  const fixedSimple = simple({ label: 'Days present', num: true, cell: (r) => (r.present ? r.present : dash) }, 'Salary');

  const groups: [string, string, PayRow[], Col<PayRow>[]][] = [
    ['Operators', 'paid by stitches: stitches ÷ 1,00,000 × rate + Rs 100 for every shift of 4 lakh or more', by('STITCH'), full ? opCols : opSimple],
    ['Helpers & cropping', 'paid by the day: (present + paid off days) × rate', by('DAILY'), full ? dayCols : daySimple],
    ['Fixed salary', 'same salary every month', by('FIXED'), full ? fixedCols : fixedSimple],
  ];
  const unset = by(undefined);
  const all = rows.filter((r) => r.payType);
  const tot = (f: (r: PayRow) => number) => all.reduce((s, r) => s + f(r), 0);
  const unpaid = all.filter((r) => !r.paid && r.net > 0);

  return (
    <>
      <div className="pay-totals">
        <div><span>Total pay</span><strong>{money(tot((r) => r.gross))}</strong></div>
        <div><span>Advances given</span><strong>{money(tot((r) => r.advances))}</strong></div>
        <div><span>To pay (after advances)</span><strong>{money(tot((r) => r.net))}</strong></div>
        <div><span>Still to pay</span><strong className={unpaid.length ? 'text-danger' : 'text-green'}>{money(unpaid.reduce((s, r) => s + r.net, 0))}<small>{unpaid.length ? ` · ${unpaid.length} ${unpaid.length === 1 ? 'person' : 'people'}` : ' · all paid'}</small></strong></div>
      </div>
      {earlier.length > 0 && (
        <p className="xp-warn">
          Not paid from earlier months: {earlier.slice(0, 6).map((x) => `${x.employee.name} ${money(x.net)} (${fmtMonth(x.month)})`).join(', ')}
          {earlier.length > 6 ? ` and ${earlier.length - 6} more` : ''}.
        </p>
      )}
      {all.length > 0 && <div className="toolbar" style={{ margin: '4px 0 6px' }}>
        <span className="muted small">Tick “Paid” when you hand over the money. Click a name to see how the pay was worked out.</span>
        <span className="spacer" />
        <label className="check small"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Show every column</label>
      </div>}
      {groups.map(([title, hint, list, cols]) =>
        list.length ? (
          <section key={title} className="pay-group">
            <h3 className="section-title">{title} <span className="muted small">· {hint}</span></h3>
            <Sheet cols={cols} rows={list} dense onRowClick={(r) => onOpen(r.id)} rowClass={(r) => (r.paid ? 'row-done' : '')} />
          </section>
        ) : null,
      )}
      {unset.length > 0 && (
        <p className="pf-note">
          Pay not set for {unset.map((r) => r.employee.name).join(', ')} — open the person (Staff list → click the name → Edit details) and choose how they are paid.
        </p>
      )}
      {all.length === 0 && unset.length === 0 && <p className="muted">{month > currentMonth() ? 'This month has not started yet.' : 'No staff yet.'}</p>}
      <p className="pf-note">When advances are more than the pay, the minus (red) is taken from next month’s pay automatically.</p>
    </>
  );
}

export function payrollCSV(db: ReturnType<typeof useStore.getState>, month: string) {
  const rows = payrollMonth(db, month).filter((r) => r.payType);
  downloadCSV(
    `payroll-${month}.csv`,
    ['Name', 'Pay type', 'Present', 'Off (paid)', 'Absent', 'Stitches', '4L+ shifts', '4+', '4.5', '5', 'Rate', 'Basic pay', 'Bonus', 'Extra bonus', 'Gross', 'Advances', 'From before', 'Net payable', 'Paid', 'Paid on'],
    rows.map((r) => [r.employee.name, PAY_TYPE_LABEL[r.payType!], r.present, r.off, r.leave, r.stitches, r.over4, r.band4, r.band45, r.band5, r.rate, r.base, r.bonus, r.extra, r.gross, r.advances, r.broughtForward, r.net, r.paid ? 'Yes' : 'No', r.entry?.paidDate ?? '']),
  );
}

/** One person's pay for the month: the working, the inputs, the advances */
export function PayrollForm({ employeeId, month, onClose, onAdvance }: { employeeId: string; month: string; onClose: () => void; onAdvance: (a: Advance | 'new', employeeId?: string) => void }) {
  const db = useStore();
  const emp = db.employees.find((e) => e.id === employeeId)!;
  const r = payFor(db, emp, month);
  const t = r.payType;
  const [f, setF] = useState({
    rate: (r.entry?.rate ?? r.rate) as number | '',
    bonus: (r.entry?.bonus ?? '') as number | '',
    extra: (r.entry?.extra ?? '') as number | '',
    note: r.entry?.note ?? '',
    paid: r.paid,
    paidDate: r.entry?.paidDate ?? today(),
  });
  const rate = f.rate === '' ? 0 : f.rate;
  const base = t === 'STITCH' ? Math.round((r.stitches / LAKH) * rate) : t === 'DAILY' ? Math.round(r.paidDays * rate) : t === 'FIXED' ? Math.round(rate) : 0;
  const bonus = f.bonus === '' ? r.autoBonus : f.bonus;
  const extra = f.extra === '' ? 0 : f.extra;
  const gross = base + bonus + extra;
  const net = gross - r.advances + r.broughtForward;
  const advances = db.advances.filter((a) => a.employeeId === emp.id && a.date.slice(0, 7) === month).sort((a, b) => a.date.localeCompare(b.date));

  const save = () => {
    if (!t) return notify('Choose how this person is paid first (Edit employee).', 'error');
    if (f.rate === '' || f.rate < 0) return notify('Enter the rate', 'error');
    if ((f.bonus !== '' && f.bonus < 0) || (f.extra !== '' && f.extra < 0)) return notify('Bonus cannot be negative', 'error');
    savePay(db, r, month, {
      rate: f.rate,
      bonus: f.bonus === '' ? undefined : f.bonus,
      extra: f.extra === '' ? undefined : f.extra,
      note: f.note.trim() || undefined,
      paid: f.paid,
      paidDate: f.paid ? f.paidDate || today() : undefined,
      paidAmount: f.paid ? Math.max(0, net) : undefined,
    });
    notify('Pay saved');
    onClose();
  };

  const working: [string, React.ReactNode, string?][] =
    t === 'STITCH'
      ? [
          ['Stitches', `${num(r.stitches)} in ${r.shifts} shifts`],
          ['Stitch pay', `${num(r.stitches / LAKH, 2)} lakh × ${num(rate)} = ${num(base)}`],
          ['Bonus', f.bonus === '' ? `${r.over4} shifts of 4 lakh+ × ${STITCH_BONUS.perShift} = ${num(bonus)}` : `${num(bonus)} (typed)`],
        ]
      : t === 'DAILY'
        ? [
            ['Days paid', `${r.present} present + ${r.off} off = ${r.paidDays}${r.leave ? ` (${r.leave} absent, not paid)` : ''}`],
            ['Day pay', `${r.paidDays} × ${num(rate)} = ${num(base)}`],
            ['Bonus', num(bonus)],
          ]
        : [['Monthly salary', num(base)], ['Bonus', num(bonus)]];

  return (
    <Modal title={`${emp.name} — pay for ${fmtMonth(month)}`} onClose={onClose} width={640} footer={<FormButtons onSave={save} onCancel={onClose} />}>
      {!t ? (
        <p className="xp-warn">How {emp.name} is paid is not set. Open Staff list → {emp.name} → Edit details and choose the pay type and rate.</p>
      ) : (
        <>
          <p className="muted small" style={{ marginTop: 0 }}>{PAY_TYPE_LABEL[t]}</p>
          <div className="pay-working">
            {working.map(([k, v]) => (
              <div key={k}><span>{k}</span><b>{v}</b></div>
            ))}
            {extra > 0 && <div><span>{t === 'DAILY' ? 'Bonus-2' : 'Extra bonus'}</span><b>{num(extra)}</b></div>}
            <div className="pw-sum"><span>Gross salary</span><b>{money(gross)}</b></div>
            <div><span>Advances this month</span><b>− {num(r.advances)}</b></div>
            {r.broughtForward !== 0 && <div><span>Still owed by worker from before</span><b className="text-danger">− {num(-r.broughtForward)}</b></div>}
            <div className="pw-net"><span>{net < 0 ? 'Worker owes (carries to next month)' : 'To pay'}</span><b className={net < 0 ? 'text-danger' : ''}>{money(net)}</b></div>
          </div>

          <div className="form">
            <Field label={`Rate (${RATE_UNIT[t]})`} hint="For this month only. The usual rate is on the employee.">
              <NumInput value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />
            </Field>
            <Field label="Bonus" hint={t === 'STITCH' ? `Empty = automatic (${num(r.autoBonus)})` : undefined}>
              <NumInput value={f.bonus} onChange={(v) => setF({ ...f, bonus: v })} placeholder={t === 'STITCH' ? String(r.autoBonus) : '0'} />
            </Field>
            <Field label={t === 'DAILY' ? 'Bonus-2' : 'Extra bonus (E-B)'}>
              <NumInput value={f.extra} onChange={(v) => setF({ ...f, extra: v })} placeholder="0" />
            </Field>
            <Field label="Note">
              <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
            </Field>
            <label className="check">
              <input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> Paid
            </label>
            {f.paid && (
              <Field label="Paid on">
                <input className="input" type="date" value={f.paidDate} onChange={(e) => setF({ ...f, paidDate: e.target.value })} />
              </Field>
            )}
          </div>
        </>
      )}

      <div className="toolbar" style={{ marginTop: 14, marginBottom: 6 }}>
        <h3 className="section-title" style={{ margin: 0 }}>Advances in {fmtMonth(month)}</h3>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => onAdvance('new', emp.id)}>Give advance</button>
      </div>
      <Sheet
        cols={[
          { label: 'Date', cell: (a: Advance) => fmtShort(a.date) },
          { label: 'Amount', num: true, cell: (a: Advance) => <span className="strong">{num(a.amount)}</span>, total: (l: Advance[]) => num(l.reduce((s, a) => s + a.amount, 0)) },
          { label: 'Paid by', cell: (a: Advance) => a.method ?? '' },
          { label: 'Note', cell: (a: Advance) => <span className="muted">{a.note}</span> },
        ]}
        rows={advances}
        onRowClick={(a) => onAdvance(a)}
        empty="No advances this month."
      />
    </Modal>
  );
}

/** Date-wise advance log of the month, like the ADV list of the salary sheet */
export function AdvancesView({ month, q, onOpen }: { month: string; q: (e: Employee) => boolean; onOpen: (a: Advance) => void }) {
  const db = useStore();
  const byEmp = new Map(db.employees.map((e) => [e.id, e]));
  const rows = db.advances
    .filter((a) => a.date.slice(0, 7) === month && (!byEmp.get(a.employeeId) || q(byEmp.get(a.employeeId)!)))
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Sheet
      cols={[
        { label: 'Date', cell: (a: Advance) => <span className="nowrap">{fmtShort(a.date)}</span> },
        { label: 'Name', cell: (a: Advance) => <span className="strong">{byEmp.get(a.employeeId)?.name ?? '?'}</span> },
        { label: 'Amount', num: true, cell: (a: Advance) => <span className="strong">{num(a.amount)}</span>, total: (l: Advance[]) => num(l.reduce((s, a) => s + a.amount, 0)) },
        { label: 'Paid by', cell: (a: Advance) => a.method ?? '' },
        { label: 'Note', cell: (a: Advance) => <span className="muted">{a.note}</span> },
      ]}
      rows={rows}
      onRowClick={onOpen}
      empty="No advances this month. Give them on the daily sheet, or with “Give advance”."
    />
  );
}

export function AdvanceForm({ advance, employeeId, onClose }: { advance?: Advance; employeeId?: string; onClose: () => void }) {
  const db = useStore();
  const [f, setF] = useState({
    employeeId: advance?.employeeId ?? employeeId ?? '',
    date: advance?.date ?? today(),
    amount: (advance?.amount ?? '') as number | '',
    method: advance?.method ?? 'Cash',
    note: advance?.note ?? '',
  });
  const staff = db.employees.filter((e) => e.active || e.id === f.employeeId).sort((a, b) => a.name.localeCompare(b.name));
  const save = () => {
    if (!f.employeeId) return notify('Choose the person', 'error');
    if (!f.date) return notify('Enter the date', 'error');
    if (f.amount === '' || f.amount <= 0) return notify('Enter the amount', 'error');
    db.save('advances', { id: advance?.id ?? uid(), employeeId: f.employeeId, date: f.date, amount: f.amount, method: f.method || undefined, note: f.note.trim() || undefined });
    const paid = db.payroll.find((p) => p.employeeId === f.employeeId && p.month === f.date.slice(0, 7) && p.paid);
    notify(paid ? 'Advance saved — that month is already marked paid, check the pay sheet' : 'Advance saved', paid ? 'error' : 'success');
    onClose();
  };
  const del = async () => {
    if (advance && (await confirmAction(`Delete this advance of ${money(advance.amount)} (${fmtDate(advance.date)})?`))) {
      db.remove('advances', advance.id);
      onClose();
    }
  };
  return (
    <Modal title={advance ? 'Edit advance' : 'Give advance'} onClose={onClose} width={520} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={advance ? del : undefined} />}>
      <div className="form">
        <Field label="Name">
          <Select value={f.employeeId} onChange={(v) => setF({ ...f, employeeId: v })} placeholder="— choose —" options={staff.map((e) => ({ value: e.id, label: e.name }))} />
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Amount (Rs)">
          <NumInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
        </Field>
        <Field label="Paid by">
          <Select value={f.method} onChange={(v) => setF({ ...f, method: v })} options={PAYMENT_METHODS} />
        </Field>
        <Field label="Note" wide>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
      <p className="hint-line">Deducted from the pay of the month of this date.</p>
    </Modal>
  );
}

