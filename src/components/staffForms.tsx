// Forms for machine operators: employee details and the daily entry sheet
// (stitches per machine + shift, and attendance). Pay is worked out in ../store/payroll.

import { useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { Field, FormButtons, Modal, NumInput, Select, confirmAction } from './ui';
import { notify } from './ui/toast';
import { useStore } from '../store/store';
import { ATTENDANCE_LABEL, SHIFTS, SHIFT_LABEL, attendanceId, stitchId } from '../store/selectors';
import { addDays, fmtDate, num, today, uid } from '../lib/format';
import type { Advance, AttendanceStatus, BonusRule, Employee, PayType, Shift } from '../types';
import { DEFAULT_BONUS_RULES, PAY_TYPE_LABEL, RATE_UNIT, bonusRulesText, lakhText, shiftBonus } from '../store/payroll';
import { MARK, MarkLegend, keyMark, nextMark } from './attendance';

/** Select value for a shift that ran without an operator */
export const NO_OP = '__none__';
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Stitches are typed in thousands, like the production sheet: 445 → 445,000 */
export const fromThousands = (v: number) => Math.round(v * 1000);
export const toThousands = (v: number) => v / 1000;
export const MAX_THOUSANDS = 5000; // 5 million in one shift can only be a typing mistake

/* ======================= Employee ======================= */
type RuleRow = { key: string; min: number | ''; bonus: number | '' };
const ruleRows = (rules: BonusRule[]): RuleRow[] => rules.map((r) => ({ key: uid(), min: r.min, bonus: r.bonus }));
const sameRules = (a: BonusRule[], b: BonusRule[]) => a.length === b.length && a.every((r, i) => r.min === b[i].min && r.bonus === b[i].bonus);

/** Check the typed rules: both boxes filled, numbers above 0, no stitch level twice. Returns rules lowest first, or an error. */
export function readBonusRules(rows: { min: number | ''; bonus: number | '' }[]): BonusRule[] | string {
  const out: BonusRule[] = [];
  for (const r of rows) {
    if (r.min === '' && r.bonus === '') continue;
    if (r.min === '' || !(r.min > 0)) return 'Bonus rules: enter the minimum stitches per shift for every rule';
    if (r.bonus === '' || !(r.bonus > 0)) return 'Bonus rules: enter the bonus amount (Rs) for every rule';
    if (out.some((x) => x.min === r.min)) return `Bonus rules: ${num(r.min)} stitches is there twice`;
    out.push({ min: Math.round(r.min), bonus: r.bonus });
  }
  return out.sort((a, b) => a.min - b.min);
}

/** Operator's stitch bonus: one line per rule, each shift earns the highest rule it reaches */
function BonusRulesEditor({ rows, onChange }: { rows: RuleRow[]; onChange: (rows: RuleRow[]) => void }) {
  const set = (key: string, patch: Partial<RuleRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const checked = readBonusRules(rows);
  const example = typeof checked === 'string' || !checked.length ? null : checked[checked.length - 1];
  return (
    <div className="field wide bonus-rules">
      <span className="field-label">Stitch bonus per shift</span>
      {rows.length > 0 && (
        <div className="br-head" aria-hidden><span>Min stitches per shift</span><span>Bonus (Rs)</span><span /></div>
      )}
      {rows.map((r, i) => (
        <div className="br-row" key={r.key}>
          <span className="br-min">
            <input className="input" type="number" inputMode="numeric" min={0} step="any" aria-label={`Rule ${i + 1}: minimum stitches per shift`} placeholder="e.g. 400000" value={r.min} onChange={(e) => set(r.key, { min: e.target.value === '' ? '' : Number(e.target.value) })} />
            {r.min !== '' && r.min > 0 && <small className="muted">{lakhText(r.min)}</small>}
          </span>
          <input className="input" type="number" inputMode="decimal" min={0} step="any" aria-label={`Rule ${i + 1}: bonus amount in rupees`} placeholder="e.g. 100" value={r.bonus} onChange={(e) => set(r.key, { bonus: e.target.value === '' ? '' : Number(e.target.value) })} />
          <button type="button" className="icon-btn" onClick={() => onChange(rows.filter((x) => x.key !== r.key))} aria-label={`Remove rule ${i + 1}`} title="Remove this rule"><X size={15} /></button>
        </div>
      ))}
      <div className="br-foot">
        <button type="button" className="btn btn-ghost" onClick={() => onChange([...rows, { key: uid(), min: '', bonus: '' }])}><Plus size={15} /> Add rule</button>
        <span className="field-hint">
          {typeof checked === 'string'
            ? checked
            : !checked.length
              ? 'No rules = no stitch bonus for this person.'
              : <>{bonusRulesText(checked)}. Each shift gets only its highest rule{example && checked.length > 1 ? <> — e.g. a shift of {num(example.min + 20_000)} earns Rs {num(shiftBonus(checked, example.min + 20_000)!.bonus)}</> : null}.</>}
        </span>
      </div>
    </div>
  );
}

export function EmployeeForm({ employee, onClose }: { employee?: Employee; onClose: () => void }) {
  const db = useStore();
  const [f, setF] = useState({
    name: employee?.name ?? '',
    role: employee?.role ?? 'Operator',
    phone: employee?.phone ?? '',
    machineId: employee?.machineId ?? '',
    shift: (employee?.shift ?? '') as Shift | '',
    joinDate: employee?.joinDate ?? '',
    active: employee?.active ?? true,
    notes: employee?.notes ?? '',
    payType: (employee?.payType ?? '') as PayType | '',
    payRate: (employee?.payRate ?? '') as number | '',
  });
  // operators start with the usual rule (4 lakh → Rs 100) until it is changed here
  const [rules, setRules] = useState<RuleRow[]>(() => ruleRows(employee?.bonusRules ?? DEFAULT_BONUS_RULES));
  const save = () => {
    if (!f.name.trim()) return notify('Please enter the name', 'error');
    if (db.employees.some((e) => e.id !== employee?.id && same(e.name, f.name))) return notify('Someone with this name already exists. Add something to tell them apart, e.g. AHMED (OFFICE).', 'error');
    if (f.payType && (f.payRate === '' || f.payRate < 0)) return notify('Enter the pay rate', 'error');
    let bonusRules: BonusRule[] | undefined;
    if (f.payType === 'STITCH') {
      const read = readBonusRules(rules);
      if (typeof read === 'string') return notify(read, 'error');
      // someone still on the usual rule keeps "not set", so nothing changes for them
      bonusRules = !employee?.bonusRules && sameRules(read, DEFAULT_BONUS_RULES) ? undefined : read;
    }
    db.save('employees', {
      id: employee?.id ?? uid(),
      name: f.name.trim(),
      role: f.role.trim() || undefined,
      phone: f.phone.trim() || undefined,
      machineId: f.machineId || undefined,
      shift: f.shift || undefined,
      joinDate: f.joinDate || undefined,
      active: f.active,
      notes: f.notes.trim() || undefined,
      payType: f.payType || undefined,
      payRate: f.payType && f.payRate !== '' ? f.payRate : undefined,
      bonusRules,
    });
    notify(employee ? 'Employee saved' : 'Employee added');
    onClose();
  };
  const del = async () => {
    if (!employee) return;
    if (db.stitches.some((s) => s.employeeId === employee.id) || db.attendance.some((a) => a.employeeId === employee.id) || db.advances.some((a) => a.employeeId === employee.id) || db.payroll.some((p) => p.employeeId === employee.id))
      return notify('This person has production, attendance or pay records. Switch “Working here” off instead.', 'error');
    if (await confirmAction(`Delete ${employee.name}?`)) {
      db.remove('employees', employee.id);
      onClose();
    }
  };
  return (
    <Modal title={employee ? 'Edit details' : 'Add person'} onClose={onClose} width={560} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={employee ? del : undefined} />}>
      <div className="form">
        <Field label="Name">
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. HARIS" autoFocus={!employee} />
        </Field>
        <Field label="Work">
          <input className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="Operator, Helper, Cropping…" list="staff-roles" />
          <datalist id="staff-roles">{['Operator', 'Helper', 'Cropping', 'Supervisor', 'Designer', 'Guard', 'Office'].map((r) => <option key={r} value={r} />)}</datalist>
        </Field>
        <Field label="Paid">
          <Select
            value={f.payType}
            onChange={(v) => setF({ ...f, payType: v as PayType | '' })}
            placeholder="— not set —"
            options={(['STITCH', 'DAILY', 'FIXED'] as PayType[]).map((t) => ({ value: t, label: PAY_TYPE_LABEL[t] }))}
          />
        </Field>
        <Field label={f.payType ? `Rate (Rs ${RATE_UNIT[f.payType]})` : 'Rate'} hint={f.payType === 'STITCH' ? 'e.g. 300 = Rs 300 for every 1,00,000 stitches' : undefined}>
          <NumInput value={f.payRate} onChange={(v) => setF({ ...f, payRate: v })} />
        </Field>
        {f.payType === 'STITCH' && <BonusRulesEditor rows={rules} onChange={setRules} />}
        <Field label="Usual machine">
          <Select value={f.machineId} onChange={(v) => setF({ ...f, machineId: v })} placeholder="— none —" options={db.machines.filter((m) => m.active || m.id === f.machineId).map((m) => ({ value: m.id, label: m.name }))} />
        </Field>
        <Field label="Usual shift">
          <Select value={f.shift} onChange={(v) => setF({ ...f, shift: v as Shift | '' })} placeholder="— none —" options={SHIFTS.map((s) => ({ value: s, label: SHIFT_LABEL[s] }))} />
        </Field>
        <Field label="Phone">
          <input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="Joining date">
          <input className="input" type="date" value={f.joinDate} onChange={(e) => setF({ ...f, joinDate: e.target.value })} />
        </Field>
        <Field label="Notes" wide>
          <input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Working here
        </label>
      </div>
    </Modal>
  );
}

/* ======================= Daily entry ======================= */
interface Slot {
  key: string; // machine|shift
  machineId: string;
  shift: Shift;
  employeeId: string;
  design: string;
  thousands: number | '';
}

/** An advance given on this day (cash handed over with the daily sheet) */
interface AdvDraft {
  key: string;
  saved?: Advance;
  employeeId: string;
  amount: number | '';
  note: string;
}

/** Everything of one day on one screen: stitches for every machine and shift, attendance, advances. */
export function DailyEntry({ date: initial, onClose }: { date?: string; onClose: () => void }) {
  const [date, setDate] = useState(initial ?? today());
  const [dirty, setDirty] = useState(false);
  const change = async (d: string) => {
    if (!d || d === date) return;
    if (dirty && !(await confirmAction('Changes on this day are not saved. Leave them?', 'Leave'))) return;
    setDirty(false);
    setDate(d);
  };
  return <DaySheet key={date} date={date} onDate={change} onDirty={() => setDirty(true)} onClose={onClose} />;
}

function DaySheet({ date, onDate, onDirty, onClose }: { date: string; onDate: (d: string) => void; onDirty: () => void; onClose: () => void }) {
  const db = useStore();
  const dayStitches = db.stitches.filter((s) => s.date === date);
  const dayMarks = db.attendance.filter((a) => a.date === date);
  const machines = db.machines.filter((m) => m.active || dayStitches.some((s) => s.machineId === m.id));
  const staff = db.employees.filter((e) => e.active || dayMarks.some((a) => a.employeeId === e.id) || dayStitches.some((s) => s.employeeId === e.id));
  const operators = [{ value: NO_OP, label: 'No operator (not paid)' }, ...[...staff].sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ value: e.id, label: e.name }))];
  const designs = [...new Set([...db.stitches.map((s) => s.design ?? ''), ...db.orders.map((o) => o.design)].filter(Boolean))].sort();

  const [slots, setSlots] = useState<Slot[]>(() =>
    machines.flatMap((m) =>
      SHIFTS.map((shift) => {
        const saved = dayStitches.find((s) => s.machineId === m.id && s.shift === shift);
        const usual = db.employees.find((e) => e.active && e.machineId === m.id && e.shift === shift);
        return {
          key: `${m.id}|${shift}`,
          machineId: m.id,
          shift,
          employeeId: saved ? (saved.employeeId ?? NO_OP) : (usual?.id ?? ''),
          design: saved?.design ?? '',
          thousands: saved ? toThousands(saved.stitches) : ('' as number | ''),
        };
      }),
    ),
  );
  const [marks, setMarks] = useState<Record<string, AttendanceStatus | undefined>>(() => Object.fromEntries(dayMarks.map((a) => [a.employeeId, a.status])));
  const [advs, setAdvs] = useState<AdvDraft[]>(() =>
    db.advances
      .filter((a) => a.date === date && a.amount > 0) // a name still waiting for its ADV stays on the Advances sheet
      .map((a) => ({ key: a.id, saved: a, employeeId: a.employeeId, amount: a.amount, note: a.note ?? '' })),
  );
  const setAdv = (key: string, patch: Partial<AdvDraft>) => {
    onDirty();
    setAdvs((list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));
  };
  const addAdv = () => {
    onDirty();
    setAdvs((list) => [...list, { key: uid(), employeeId: '', amount: '', note: '' }]);
  };
  const dropAdv = (key: string) => {
    onDirty();
    setAdvs((list) => list.filter((a) => a.key !== key));
  };
  const advStaff = db.employees.filter((e) => e.active || advs.some((a) => a.employeeId === e.id)).sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ value: e.id, label: e.name }));

  const setSlot = (key: string, patch: Partial<Slot>) => {
    onDirty();
    setSlots((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  };
  const setMark = (id: string, status: AttendanceStatus | undefined) => {
    onDirty();
    setMarks((m) => ({ ...m, [id]: status }));
  };
  const total = slots.reduce((s, x) => s + (x.thousands === '' ? 0 : fromThousands(x.thousands)), 0);
  const count = (st: AttendanceStatus[]) => staff.filter((e) => marks[e.id] && st.includes(marks[e.id]!)).length;
  const unmarked = staff.filter((e) => !marks[e.id]).length;
  const advTotal = advs.reduce((s, a) => s + (a.amount === '' ? 0 : a.amount), 0);

  const save = () => {
    const name = (s: Slot) => `${db.machines.find((m) => m.id === s.machineId)?.name} ${SHIFT_LABEL[s.shift]}`;
    for (const s of slots) {
      if (s.thousands === '') continue;
      if (s.thousands < 0) return notify(`${name(s)}: stitches cannot be negative`, 'error');
      if (s.thousands >= MAX_THOUSANDS) return notify(`${name(s)}: type stitches in thousands — 445 means 445,000`, 'error');
      if (!s.employeeId) return notify(`${name(s)}: choose the operator (or “No operator”)`, 'error');
    }
    const advName = (a: AdvDraft) => db.employees.find((e) => e.id === a.employeeId)?.name ?? 'Advance';
    const advKeep = advs.filter((a) => a.employeeId || a.amount !== '' || a.saved);
    for (const a of advKeep) {
      if (!a.employeeId) return notify('Advances: choose who got the money', 'error');
      if (a.amount === '' || a.amount <= 0) return notify(`${advName(a)}: enter the advance amount (or remove the line)`, 'error');
    }
    for (const s of slots) {
      const id = stitchId(date, s.machineId, s.shift);
      const existing = db.stitches.find((x) => x.date === date && x.machineId === s.machineId && x.shift === s.shift);
      if (s.thousands === '') {
        if (existing) db.remove('stitches', existing.id);
        continue;
      }
      db.save('stitches', { id: existing?.id ?? id, date, machineId: s.machineId, shift: s.shift, employeeId: s.employeeId === NO_OP ? undefined : s.employeeId, design: s.design.trim() || undefined, stitches: fromThousands(s.thousands), note: existing?.note });
    }
    for (const e of staff) {
      const existing = db.attendance.find((a) => a.date === date && a.employeeId === e.id);
      const status = marks[e.id];
      if (!status) {
        if (existing) db.remove('attendance', existing.id);
      } else if (existing?.status !== status) {
        db.save('attendance', { id: existing?.id ?? attendanceId(date, e.id), date, employeeId: e.id, status, note: existing?.note });
      }
    }
    const month = date.slice(0, 7);
    let paidMonth = false;
    for (const a of db.advances.filter((x) => x.date === date && x.amount > 0 && !advKeep.some((d) => d.saved?.id === x.id))) db.remove('advances', a.id);
    for (const a of advKeep) {
      const amount = a.amount as number;
      const note = a.note.trim() || undefined;
      if (a.saved && a.saved.employeeId === a.employeeId && a.saved.amount === amount && a.saved.note === note) continue;
      db.save('advances', { id: a.saved?.id ?? uid(), employeeId: a.employeeId, date, amount, method: a.saved?.method ?? 'Cash', note });
      if (db.payroll.some((p) => p.employeeId === a.employeeId && p.month === month && p.paid)) paidMonth = true;
    }
    if (paidMonth) notify(`Saved ${fmtDate(date)} — an advance went to someone already marked paid for this month; check Month pay`, 'error');
    else notify(`Saved ${fmtDate(date)}`);
    onClose();
  };

  return (
    <Modal title="One day — all machines" onClose={onClose} width={900} footer={<FormButtons onSave={save} onCancel={onClose} saveLabel="Save this day" />}>
      <div className="day-bar">
        <button type="button" className="icon-btn" aria-label="Previous day" onClick={() => onDate(addDays(date, -1))}><ChevronLeft size={18} /></button>
        <input className="input" type="date" value={date} onChange={(e) => onDate(e.target.value)} />
        <button type="button" className="icon-btn" aria-label="Next day" onClick={() => onDate(addDays(date, 1))}><ChevronRight size={18} /></button>
        <strong className="day-name">{fmtDate(date)}</strong>
      </div>
      <div className="day-sum">
        <span><b>{num(total)}</b> stitches</span>
        <span><b>{count(['PRESENT', 'LATE'])}</b> present</span>
        {count(['OFF']) > 0 && <span><b>{count(['OFF'])}</b> off (paid)</span>}
        {count(['LEAVE']) > 0 && <span className="text-danger"><b>{count(['LEAVE'])}</b> absent</span>}
        {unmarked > 0 && <span className="text-warn"><b>{unmarked}</b> not marked yet</span>}
        {advTotal > 0 && <span><b>{num(advTotal)}</b> advances</span>}
      </div>

      <h3 className="section-title step-title"><span className="step-no">1</span> Machines — stitches per shift</h3>
      <datalist id="stitch-designs">
        {designs.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <div className="sheet-wrap">
        <table className="sheet entry-grid">
          <thead>
            <tr>
              <th>Machine</th>
              <th>Shift</th>
              <th>Operator</th>
              <th>Design / code</th>
              <th>Stitches (thousands)</th>
              <th className="num">Stitches</th>
            </tr>
          </thead>
          <tbody>
            {slots.map((s) => (
              <tr key={s.key}>
                <td className="cell-primary" data-label="Machine"><b>{db.machines.find((m) => m.id === s.machineId)?.name}</b> <span className="phone-only muted">· {SHIFT_LABEL[s.shift]} shift</span></td>
                <td className="desk-only" data-label="Shift">{SHIFT_LABEL[s.shift]}</td>
                <td className="cell-wide" data-label="Operator"><Select value={s.employeeId} onChange={(v) => setSlot(s.key, { employeeId: v })} placeholder="—" options={operators} /></td>
                <td data-label="Design / code"><input className="input" list="stitch-designs" value={s.design} onChange={(e) => setSlot(s.key, { design: e.target.value })} /></td>
                <td data-label="Stitches (thousands)">
                  <input
                    className="input num-in"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    aria-label={`Stitches ${db.machines.find((m) => m.id === s.machineId)?.name} ${SHIFT_LABEL[s.shift]}`}
                    value={s.thousands}
                    onChange={(e) => setSlot(s.key, { thousands: e.target.value === '' ? '' : Number(e.target.value) })}
                  />
                </td>
                <td className="num" data-label="Stitches">{s.thousands === '' ? <span className="muted">—</span> : num(fromThousands(s.thousands))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint-line">Type 445 for 445,000. Leave empty if not entered yet; type 0 if the machine did not run.</p>

      <div className="toolbar step-bar">
        <h3 className="section-title step-title"><span className="step-no">2</span> Who came today</h3>
        <span className="spacer" />
        {unmarked > 0 && <button type="button" className="btn" onClick={() => staff.forEach((e) => !marks[e.id] && setMark(e.id, 'PRESENT'))}>Mark the other {unmarked} Present</button>}
      </div>
      <MarkLegend />
      <div className="att-chips">
        {staff.map((e) => {
          const st = marks[e.id];
          return (
            <button
              type="button"
              key={e.id}
              className="att-chip"
              aria-label={`${e.name}: ${st ? ATTENDANCE_LABEL[st] : 'not marked'}`}
              onClick={() => setMark(e.id, nextMark(st))}
              onKeyDown={(ev) => {
                const m = keyMark(ev.key);
                if (m === undefined) return;
                ev.preventDefault();
                setMark(e.id, m ?? undefined);
              }}
            >
              <span className="nm">{e.name}</span>
              <span className={`att-cell ${st ? st.toLowerCase() : ''}`}>{st ? MARK[st] : ''}</span>
            </button>
          );
        })}
        {staff.length === 0 && <p className="muted">Add staff first (Staff list → Add person).</p>}
      </div>

      <div className="toolbar step-bar">
        <h3 className="section-title step-title"><span className="step-no">3</span> Advances given today <span className="muted small">(if any)</span></h3>
        <span className="spacer" />
        <button type="button" className="btn" onClick={addAdv}><Plus size={15} /> Add advance</button>
      </div>
      {advs.length === 0 ? (
        <p className="hint-line" style={{ marginTop: -4 }}>None. Cash given to a worker today is taken from their pay this month.</p>
      ) : (
        <div className="adv-lines">
          {advs.map((a) => (
            <div key={a.key} className="adv-line">
              <Select value={a.employeeId} onChange={(v) => setAdv(a.key, { employeeId: v })} placeholder="— who —" options={advStaff} />
              <NumInput value={a.amount} onChange={(v) => setAdv(a.key, { amount: v })} placeholder="Rs" />
              <input className="input" value={a.note} onChange={(e) => setAdv(a.key, { note: e.target.value })} placeholder="Note (optional)" />
              <button type="button" className="icon-btn" aria-label="Remove this advance" onClick={() => dropAdv(a.key)}><X size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
