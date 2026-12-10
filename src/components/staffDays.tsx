// Month overview of every machine (dates down, machine + shift across, like the PRODUCTION sheet)
// and small date helpers shared by the staff screens.

import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { Sheet, type Col } from './ui';
import { toThousands } from './staffForms';
import { useStore } from '../store/store';
import { SHIFTS, SHIFT_LABEL, byId } from '../store/selectors';
import { num } from '../lib/format';
import { allDays, dayName } from '../lib/days';
import { downloadCSV } from '../lib/files';

const dash = <span className="muted">—</span>;

/** Every machine and shift of the month at a glance, figures in thousands. Click a date to open that day. */
export function AllMachinesGrid({ month, onDay }: { month: string; onDay: (date: string) => void }) {
  const db = useStore();
  const machinesById = useMemo(() => byId(db.machines), [db.machines]);
  const employeesById = useMemo(() => byId(db.employees), [db.employees]);
  const inMonth = db.stitches.filter((s) => s.date.slice(0, 7) === month);
  const monthStitches = inMonth.reduce((s, x) => s + x.stitches, 0);
  const rows = allDays(month).map((id) => ({ id }));

  const machines = db.machines.filter((mc) => mc.active || inMonth.some((s) => s.machineId === mc.id));
  const slots = machines.flatMap((mc) => SHIFTS.map((shift) => ({ machineId: mc.id, shift, label: `${mc.name} ${SHIFT_LABEL[shift]}` })));
  const bySlot = new Map(inMonth.map((s) => [`${s.date}|${s.machineId}|${s.shift}`, s]));
  const dayTotal = (d: string) => inMonth.filter((s) => s.date === d).reduce((s, x) => s + x.stitches, 0);
  const cols: Col<{ id: string }>[] = [
    { label: 'Date', cell: (r) => <span className="nowrap strong">{Number(r.id.slice(8))} <span className="muted small">{dayName(r.id)}</span></span> },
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

  const exportCSV = () =>
    downloadCSV(
      `stitch-production-${month}.csv`,
      ['Date', 'Machine', 'Shift', 'Operator', 'Design / code', 'Stitches'],
      [...inMonth]
        .sort((a, b) => a.date.localeCompare(b.date) || (machinesById.get(a.machineId)?.name ?? '').localeCompare(machinesById.get(b.machineId)?.name ?? '') || a.shift.localeCompare(b.shift))
        .map((s) => [s.date, machinesById.get(s.machineId)?.name ?? '', SHIFT_LABEL[s.shift], (s.employeeId ? employeesById.get(s.employeeId)?.name : 'No operator (not paid)') ?? '', s.design ?? '', s.stitches]),
    );

  return (
    <>
      <div className="toolbar" style={{ margin: '0 0 8px' }}>
        <span className="muted small">All machines in thousands (445 = 445,000). Month total <b>{num(monthStitches)}</b>. Click a date to open that whole day.</span>
        <span className="spacer" />
        <button className="btn btn-ghost" onClick={exportCSV}><Download size={16} /> Excel</button>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={(r) => onDay(r.id)} numbered={false} dense />
    </>
  );
}
