// Attendance kept small: one tap-to-change mark per person per day (P → X → Off → L → empty),
// a month sheet of people × dates like the Excel sheet, and the same mark used in the day sheet.

import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { useStore } from '../store/store';
import { ATTENDANCE_LABEL, attendanceId } from '../store/selectors';
import { downloadCSV } from '../lib/files';
import { today } from '../lib/format';
import { allDays, dayName } from '../lib/days';
import type { AttendanceStatus } from '../types';

export const MARK: Record<AttendanceStatus, string> = { PRESENT: 'P', LATE: 'L', OFF: 'Off', LEAVE: 'X' };
const CYCLE: (AttendanceStatus | undefined)[] = [undefined, 'PRESENT', 'LEAVE', 'OFF', 'LATE'];
export const nextMark = (s?: AttendanceStatus) => CYCLE[(CYCLE.indexOf(s) + 1) % CYCLE.length];
/** Keys that set a mark directly: P, X / A (absent), O (off), L (late); Delete clears */
export function keyMark(key: string): AttendanceStatus | null | undefined {
  const k = key.toLowerCase();
  if (k === 'p') return 'PRESENT';
  if (k === 'x' || k === 'a') return 'LEAVE';
  if (k === 'o') return 'OFF';
  if (k === 'l') return 'LATE';
  if (key === 'Delete' || key === 'Backspace') return null;
  return undefined; // not a mark key
}

export function MarkLegend({ extra }: { extra?: string }) {
  return (
    <p className="mark-legend">
      <span className="mark present">P</span> present <span className="mark leave">X</span> absent, not paid <span className="mark off">Off</span> paid day off <span className="mark late">L</span> late
      <span className="muted"> · tap a box to change it{extra ? ` · ${extra}` : ''}</span>
    </p>
  );
}

/** Save or clear one person's mark for one day */
export function useSetMark() {
  const db = useStore();
  return (date: string, employeeId: string, status?: AttendanceStatus) => {
    const ex = db.attendance.find((a) => a.date === date && a.employeeId === employeeId);
    if (!status) {
      if (ex) db.remove('attendance', ex.id);
    } else if (ex?.status !== status) {
      db.save('attendance', { id: ex?.id ?? attendanceId(date, employeeId), date, employeeId, status, note: ex?.note });
    }
  };
}

/** People down, dates 1 to 30/31 across; every tap saves */
export function AttendanceView({ month }: { month: string }) {
  const db = useStore();
  const setMark = useSetMark();
  const days = allDays(month);
  const t = today();
  const marks = useMemo(() => new Map(db.attendance.filter((a) => a.date.slice(0, 7) === month).map((a) => [`${a.date}|${a.employeeId}`, a.status])), [db.attendance, month]);
  const staff = db.employees
    .filter((e) => (e.active && (!e.joinDate || e.joinDate.slice(0, 7) <= month)) || days.some((d) => marks.has(`${d}|${e.id}`)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const count = (id: string, st: AttendanceStatus[]) => days.filter((d) => st.includes(marks.get(`${d}|${id}`)!)).length;
  const markRest = (d: string) => staff.forEach((e) => !marks.has(`${d}|${e.id}`) && setMark(d, e.id, 'PRESENT'));

  const focusCell = (r: number, c: number) => document.querySelector<HTMLElement>(`.att-sheet [data-nav="${r}-${c}"]`)?.focus();
  const onKey = (ev: React.KeyboardEvent, r: number, c: number, d: string, id: string) => {
    const mv: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] };
    if (mv[ev.key]) {
      ev.preventDefault();
      return focusCell(r + mv[ev.key][0], c + mv[ev.key][1]);
    }
    const m = keyMark(ev.key);
    if (m === undefined) return;
    ev.preventDefault();
    setMark(d, id, m ?? undefined);
    if (m) focusCell(r, c + 1); // typed a mark: go to the next day, like typing across in Excel
  };

  const exportCSV = () =>
    downloadCSV(
      `attendance-${month}.csv`,
      ['Name', ...days.map((d) => String(Number(d.slice(8)))), 'Present', 'Late', 'Off (paid)', 'Absent'],
      staff.map((e) => [e.name, ...days.map((d) => { const st = marks.get(`${d}|${e.id}`); return st ? MARK[st] : ''; }), count(e.id, ['PRESENT', 'LATE']), count(e.id, ['LATE']), count(e.id, ['OFF']), count(e.id, ['LEAVE'])]),
    );

  if (!staff.length) return <p className="muted">No staff yet — add people in the Staff list.</p>;
  return (
    <>
      <div className="toolbar" style={{ margin: '0 0 8px' }}>
        <MarkLegend extra="tap a date at the top to mark everyone not yet marked as Present · keys P X O L work too" />
        <span className="spacer" />
        <button className="btn btn-ghost" onClick={exportCSV}><Download size={16} /> Excel</button>
      </div>
      <div className="att-sheet-box">
      <div className="att-sheet-wrap">
        <table className="att-sheet">
          <thead>
            <tr>
              <th className="att-name">Name</th>
              {days.map((d) => (
                <th key={d} className={`${d === t ? 'today' : ''} ${dayName(d) === 'Sun' ? 'sun' : ''}`}>
                  <button type="button" title={`${Number(d.slice(8))} ${dayName(d)}: mark everyone not yet marked as Present`} onClick={() => markRest(d)}>
                    {Number(d.slice(8))}
                    <small>{dayName(d).slice(0, 2)}</small>
                  </button>
                </th>
              ))}
              <th className="att-tot">P</th>
              <th className="att-tot">Off</th>
              <th className="att-tot">X</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((e, r) => (
              <tr key={e.id}>
                <th className="att-name" scope="row">{e.name}{e.active ? '' : <span className="muted"> (left)</span>}</th>
                {days.map((d, c) => {
                  const st = marks.get(`${d}|${e.id}`);
                  return (
                    <td key={d} className={`${d === t ? 'today' : ''} ${dayName(d) === 'Sun' ? 'sun' : ''}`}>
                      <button
                        type="button"
                        data-nav={`${r}-${c}`}
                        className={`att-cell ${st ? st.toLowerCase() : ''}`}
                        aria-label={`${e.name}, ${Number(d.slice(8))}: ${st ? ATTENDANCE_LABEL[st] : 'not marked'}`}
                        onClick={() => setMark(d, e.id, nextMark(st))}
                        onKeyDown={(ev) => onKey(ev, r, c, d, e.id)}
                      >
                        {st ? MARK[st] : ''}
                      </button>
                    </td>
                  );
                })}
                <td className="att-tot">{count(e.id, ['PRESENT', 'LATE']) || ''}</td>
                <td className="att-tot">{count(e.id, ['OFF']) || ''}</td>
                <td className="att-tot text-danger">{count(e.id, ['LEAVE']) || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
    </>
  );
}
