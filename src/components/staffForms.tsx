// Forms for machine operators: employee details and the daily entry sheet
// (stitches per machine + shift, and attendance). Pay is worked out in ../store/payroll.

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Field, FormButtons, Modal, NumInput, Select, confirmAction } from './ui';
import { notify } from './ui/toast';
import { useStore } from '../store/store';
import { ATTENDANCE_LABEL, SHIFTS, SHIFT_LABEL, attendanceId, stitchId } from '../store/selectors';
import { addDays, fmtDate, num, today, uid } from '../lib/format';
import type { AttendanceStatus, Employee, PayType, Shift } from '../types';
import { PAY_TYPE_LABEL, RATE_UNIT } from '../store/payroll';

/** Select value for a shift that ran without an operator */
const NO_OP = '__none__';
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const STATUSES: AttendanceStatus[] = ['PRESENT', 'LATE', 'OFF', 'LEAVE'];

/** Stitches are typed in thousands, like the production sheet: 445 → 445,000 */
export const fromThousands = (v: number) => Math.round(v * 1000);
export const toThousands = (v: number) => v / 1000;
const MAX_THOUSANDS = 5000; // 5 million in one shift can only be a typing mistake

/* ======================= Employee ======================= */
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
  const save = () => {
    if (!f.name.trim()) return notify('Please enter the name', 'error');
    if (db.employees.some((e) => e.id !== employee?.id && same(e.name, f.name))) return notify('An employee with this name already exists. Add something to tell them apart, e.g. AHMED (OFFICE).', 'error');
    if (f.payType && (f.payRate === '' || f.payRate < 0)) return notify('Enter the pay rate', 'error');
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
    });
    notify(employee ? 'Employee saved' : 'Employee added');
    onClose();
  };
  const del = async () => {
    if (!employee) return;
    if (db.stitches.some((s) => s.employeeId === employee.id) || db.attendance.some((a) => a.employeeId === employee.id) || db.advances.some((a) => a.employeeId === employee.id) || db.payroll.some((p) => p.employeeId === employee.id))
      return notify('This employee has production, attendance or pay records. Switch “Working here” off instead.', 'error');
    if (await confirmAction(`Delete ${employee.name}?`)) {
      db.remove('employees', employee.id);
      onClose();
    }
  };
  return (
    <Modal title={employee ? 'Edit employee' : 'Add employee'} onClose={onClose} width={560} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={employee ? del : undefined} />}>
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

/** Everything of one day on one screen: stitches for every machine and shift, then attendance. */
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

  const setSlot = (key: string, patch: Partial<Slot>) => {
    onDirty();
    setSlots((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  };
  const setMark = (id: string, status: AttendanceStatus | undefined) => {
    onDirty();
    setMarks((m) => ({ ...m, [id]: status }));
  };
  const total = slots.reduce((s, x) => s + (x.thousands === '' ? 0 : fromThousands(x.thousands)), 0);

  const save = () => {
    const name = (s: Slot) => `${db.machines.find((m) => m.id === s.machineId)?.name} ${SHIFT_LABEL[s.shift]}`;
    for (const s of slots) {
      if (s.thousands === '') continue;
      if (s.thousands < 0) return notify(`${name(s)}: stitches cannot be negative`, 'error');
      if (s.thousands >= MAX_THOUSANDS) return notify(`${name(s)}: type stitches in thousands — 445 means 445,000`, 'error');
      if (!s.employeeId) return notify(`${name(s)}: choose the operator (or “No operator”)`, 'error');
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
    notify(`Saved ${fmtDate(date)}`);
    onClose();
  };

  return (
    <Modal title="Daily entry — production & attendance" onClose={onClose} width={900} footer={<FormButtons onSave={save} onCancel={onClose} />}>
      <div className="day-bar">
        <button type="button" className="icon-btn" aria-label="Previous day" onClick={() => onDate(addDays(date, -1))}><ChevronLeft size={18} /></button>
        <input className="input" type="date" value={date} onChange={(e) => onDate(e.target.value)} />
        <button type="button" className="icon-btn" aria-label="Next day" onClick={() => onDate(addDays(date, 1))}><ChevronRight size={18} /></button>
        <span className="spacer" />
        <span className="muted">Day total: <b>{num(total)}</b> stitches</span>
      </div>

      <h3 className="section-title">Stitch production</h3>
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

      <div className="toolbar" style={{ marginTop: 14, marginBottom: 8 }}>
        <h3 className="section-title" style={{ margin: 0 }}>Attendance</h3>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => staff.forEach((e) => !marks[e.id] && setMark(e.id, 'PRESENT'))}>Mark the rest Present</button>
      </div>
      <div className="att-list">
        {staff.map((e) => (
          <div key={e.id} className="att-row">
            <span className="strong">{e.name}</span>
            <div className="att-btns">
              {STATUSES.map((st) => (
                <button type="button" key={st} className={marks[e.id] === st ? `on ${st.toLowerCase()}` : ''} onClick={() => setMark(e.id, marks[e.id] === st ? undefined : st)}>{ATTENDANCE_LABEL[st]}</button>
              ))}
            </div>
          </div>
        ))}
        {staff.length === 0 && <p className="muted">Add employees first.</p>}
      </div>
    </Modal>
  );
}
