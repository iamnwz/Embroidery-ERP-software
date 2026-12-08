// The month's daily sheets as one simple list (one row per day), and the full Excel-style
// grids (machine × shift production, person × day attendance) tucked behind one button.

import { useMemo, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { Chips, Modal, Sheet, type Col } from './ui';
import { toThousands } from './staffForms';
import { useStore } from '../store/store';
import { ATTENDANCE_LABEL, SHIFTS, SHIFT_LABEL, byId } from '../store/selectors';
import { fmtMonth, fmtShort, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { AttendanceStatus } from '../types';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dayName = (iso: string) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];
const MARK: Record<AttendanceStatus, string> = { PRESENT: 'P', LATE: 'L', OFF: 'Off', LEAVE: 'X' };
const dash = <span className="muted">—</span>;

/** Days of the month up to today, newest first */
export function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const t = today();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
    .filter((d) => d <= t)
    .reverse();
}

interface DayRow {
  id: string; // date
  stitches: number;
  ran: number; // machine shifts with stitches
  present: number; // present + late
  off: number;
  absent: number;
  marked: number;
  advances: number;
  filled: boolean;
}

/** One row per day: what was filled, and what is still missing. Click a day to open its sheet. */
export function DaysView({ month, onDay, onGrid }: { month: string; onDay: (date: string) => void; onGrid: () => void }) {
  const db = useStore();
  const rows = useMemo<DayRow[]>(() => {
    const days = new Map<string, DayRow>(monthDays(month).map((d) => [d, { id: d, stitches: 0, ran: 0, present: 0, off: 0, absent: 0, marked: 0, advances: 0, filled: false }]));
    for (const s of db.stitches) {
      const r = days.get(s.date);
      if (!r) continue;
      r.filled = true;
      r.stitches += s.stitches;
      if (s.stitches > 0) r.ran++;
    }
    for (const a of db.attendance) {
      const r = days.get(a.date);
      if (!r) continue;
      r.filled = true;
      r.marked++;
      if (a.status === 'OFF') r.off++;
      else if (a.status === 'LEAVE') r.absent++;
      else r.present++;
    }
    for (const a of db.advances) {
      const r = days.get(a.date);
      if (r) r.advances += a.amount;
    }
    return [...days.values()];
  }, [db.stitches, db.attendance, db.advances, month]);

  const staff = db.employees.filter((e) => e.active).length;
  const slots = db.machines.filter((m) => m.active).length * SHIFTS.length;
  const filled = rows.filter((r) => r.filled).length;
  const missing = rows.filter((r) => !r.filled);
  const total = rows.reduce((s, r) => s + r.stitches, 0);
  const advances = rows.reduce((s, r) => s + r.advances, 0);

  const status = (r: DayRow) => {
    if (!r.filled) return <span className="day-status todo">Not filled</span>;
    const left = staff - r.marked;
    if (left > 0) return <span className="day-status part">{left} not marked</span>;
    return <span className="day-status done"><Check size={13} strokeWidth={3} /> Done</span>;
  };
  const cols: Col<DayRow>[] = [
    { label: 'Date', primary: true, cell: (r) => <span className="nowrap strong">{fmtShort(r.id)} <span className="muted small">{dayName(r.id)}{r.id === today() ? ' · today' : ''}</span></span> },
    { label: 'Stitches', num: true, cell: (r) => (r.stitches ? <span className="strong">{num(r.stitches)}</span> : dash), total: (l) => num(l.reduce((s, r) => s + r.stitches, 0)) },
    { label: 'Machines ran', num: true, phoneHide: true, cell: (r) => (r.filled ? `${r.ran} of ${slots}` : dash) },
    { label: 'Present', num: true, cell: (r) => (r.marked ? r.present : dash) },
    { label: 'Off (paid)', num: true, phoneHide: true, cell: (r) => (r.off ? r.off : dash) },
    { label: 'Absent', num: true, cell: (r) => (r.absent ? <span className="text-danger">{r.absent}</span> : dash) },
    { label: 'Advances', num: true, phoneHide: true, cell: (r) => (r.advances ? num(r.advances) : dash), total: (l) => num(l.reduce((s, r) => s + r.advances, 0)) },
    { label: 'Status', cell: status },
  ];

  return (
    <>
      <div className="pay-totals">
        <div><span>Stitches this month</span><strong>{num(total)}</strong></div>
        <div><span>Days filled</span><strong>{filled}<small> of {rows.length}</small></strong></div>
        <div><span>Days not filled</span><strong className={missing.length ? 'text-danger' : 'text-green'}>{missing.length}<small>{missing.length ? ` · latest ${fmtShort(missing[0].id)}` : ' · all done'}</small></strong></div>
        <div><span>Advances given</span><strong>{num(advances)}</strong></div>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={(r) => onDay(r.id)} numbered={false} rowClass={(r) => (r.filled ? '' : 'row-todo')} empty="This month has not started yet." />
      <div className="toolbar" style={{ marginTop: 12 }}>
        <span className="pf-note" style={{ margin: 0 }}>Click a day to fill or correct it — machines, attendance and advances are all on one sheet.</span>
        <span className="spacer" />
        <button type="button" className="btn btn-ghost" onClick={onGrid}>Full month grid (like Excel)</button>
      </div>
    </>
  );
}

type Grid = 'production' | 'attendance';

/** The old Excel-style month grids, for checking a whole month at a glance */
export function MonthGrid({ month, onDay, onClose }: { month: string; onDay: (date: string) => void; onClose: () => void }) {
  const db = useStore();
  const [grid, setGrid] = useState<Grid>('production');
  const machinesById = useMemo(() => byId(db.machines), [db.machines]);
  const employeesById = useMemo(() => byId(db.employees), [db.employees]);
  const inMonth = db.stitches.filter((s) => s.date.slice(0, 7) === month);
  const monthStitches = inMonth.reduce((s, x) => s + x.stitches, 0);
  const dayRows = monthDays(month).map((id) => ({ id }));
  const dateCol: Col<{ id: string }> = { label: 'Date', cell: (r) => <span className="nowrap strong">{fmtShort(r.id)} <span className="muted small">{dayName(r.id)}</span></span> };

  /* production: one column per machine + shift, figures in thousands */
  const machines = db.machines.filter((m) => m.active || inMonth.some((s) => s.machineId === m.id));
  const slots = machines.flatMap((m) => SHIFTS.map((shift) => ({ machineId: m.id, shift, label: `${m.name} ${SHIFT_LABEL[shift]}` })));
  const bySlot = new Map(inMonth.map((s) => [`${s.date}|${s.machineId}|${s.shift}`, s]));
  const dayTotal = (d: string) => inMonth.filter((s) => s.date === d).reduce((s, x) => s + x.stitches, 0);
  const prodCols: Col<{ id: string }>[] = [
    dateCol,
    ...slots.map((sl) => ({
      label: sl.label,
      num: true,
      cell: (r: { id: string }) => {
        const s = bySlot.get(`${r.id}|${sl.machineId}|${sl.shift}`);
        if (!s) return dash;
        return (
          <span className="slot-cell" title={`${num(s.stitches)} stitches${s.design ? ` · ${s.design}` : ''}`}>
            <b>{num(toThousands(s.stitches), 1)}</b>
            <span className="muted">{s.employeeId ? employeesById.get(s.employeeId)?.name : 'No operator'}</span>
          </span>
        );
      },
      total: () => num(toThousands(inMonth.filter((s) => s.machineId === sl.machineId && s.shift === sl.shift).reduce((s, x) => s + x.stitches, 0)), 1),
    })),
    { label: 'Total', num: true, cell: (r) => <span className="strong">{dayTotal(r.id) ? num(toThousands(dayTotal(r.id)), 1) : '—'}</span>, total: () => num(toThousands(monthStitches), 1) },
  ];

  /* attendance: one column per person */
  const monthMarks = db.attendance.filter((a) => a.date.slice(0, 7) === month);
  const marks = new Map(monthMarks.map((a) => [`${a.date}|${a.employeeId}`, a.status]));
  const staff = db.employees.filter((e) => e.active || monthMarks.some((a) => a.employeeId === e.id)).sort((a, b) => a.name.localeCompare(b.name));
  const attCols: Col<{ id: string }>[] = [
    dateCol,
    ...staff.map((e) => ({
      label: e.name,
      cell: (r: { id: string }) => {
        const st = marks.get(`${r.id}|${e.id}`);
        return st ? <span className={`mark ${st.toLowerCase()}`} title={ATTENDANCE_LABEL[st]}>{MARK[st]}</span> : dash;
      },
    })),
  ];

  const exportCSV = () => {
    if (grid === 'production')
      return downloadCSV(
        `stitch-production-${month}.csv`,
        ['Date', 'Machine', 'Shift', 'Operator', 'Design / code', 'Stitches'],
        [...inMonth]
          .sort((a, b) => a.date.localeCompare(b.date) || (machinesById.get(a.machineId)?.name ?? '').localeCompare(machinesById.get(b.machineId)?.name ?? '') || a.shift.localeCompare(b.shift))
          .map((s) => [s.date, machinesById.get(s.machineId)?.name ?? '', SHIFT_LABEL[s.shift], (s.employeeId ? employeesById.get(s.employeeId)?.name : 'No operator (not paid)') ?? '', s.design ?? '', s.stitches]),
      );
    downloadCSV(
      `attendance-${month}.csv`,
      ['Date', ...staff.map((e) => e.name)],
      [...dayRows].reverse().map((r) => [r.id, ...staff.map((e) => { const st = marks.get(`${r.id}|${e.id}`); return st ? ATTENDANCE_LABEL[st] : ''; })]),
    );
  };

  return (
    <Modal title={`Month grid — ${fmtMonth(month)}`} onClose={onClose} width={1200} footer={<><span className="spacer" /><button className="btn btn-primary" onClick={onClose}>Close</button></>}>
      <div className="toolbar">
        <Chips options={[{ id: 'production' as Grid, label: 'Stitch production' }, { id: 'attendance' as Grid, label: 'Attendance' }]} value={grid} onChange={setGrid} />
        <span className="spacer" />
        <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
      </div>
      <p className="hint-line" style={{ marginTop: 0, marginBottom: 10 }}>
        {grid === 'production' ? 'Figures in thousands (445 = 445,000).' : 'P present · L late · Off paid day off · X absent (not paid).'} Click a date to open that day’s sheet.
      </p>
      <Sheet cols={grid === 'production' ? prodCols : attCols} rows={dayRows} onRowClick={(r) => onDay(r.id)} numbered={false} dense empty="Nothing for this month." />
    </Modal>
  );
}
