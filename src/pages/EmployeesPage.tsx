import { useMemo, useState } from 'react';
import { CalendarPlus, ChevronLeft, ChevronRight, Download, HandCoins, Pencil, UserPlus } from 'lucide-react';
import { Chips, Modal, PageHeader, SearchBox, Sheet, type Col } from '../components/ui';
import { DailyEntry, EmployeeForm, toThousands } from '../components/staffForms';
import { useStore } from '../store/store';
import { ATTENDANCE_LABEL, SHIFTS, SHIFT_LABEL, byId, employeeMonth } from '../store/selectors';
import { addMonths, currentMonth, fmtMonth, fmtShort, matches, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Advance, AttendanceStatus, Employee } from '../types';
import { AdvanceForm, AdvancesView, PayrollForm, PayrollView, payrollCSV } from '../components/payroll';
import { payFor, rateText } from '../store/payroll';

type Tab = 'people' | 'production' | 'attendance' | 'advances' | 'payroll';
const TABS: Tab[] = ['people', 'production', 'attendance', 'advances', 'payroll'];
const MARK: Record<AttendanceStatus, string> = { PRESENT: 'P', LATE: 'L', OFF: 'Off', LEAVE: 'X' };
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayName = (iso: string) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];

/** Days of the month up to today, newest first */
function monthDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const t = today();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
    .filter((d) => d <= t)
    .reverse();
}

/** Machine operators: monthly stitches, the daily production sheet (machine × shift) and attendance. */
export default function EmployeesPage() {
  const db = useStore();
  const [tab, setTab] = useState<Tab>('people');
  const [month, setMonth] = useState(currentMonth());
  const [q, setQ] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Employee | 'new' | null>(null);
  const [pay, setPay] = useState<string | null>(null);
  const [adv, setAdv] = useState<{ advance?: Advance; employeeId?: string } | null>(null);
  useLinkParams(['open', 'tab', 'month'], (p) => {
    setOpen(p.get('open'));
    const tb = p.get('tab') as Tab | null;
    if (tb && TABS.includes(tb)) setTab(tb);
    const m = p.get('month');
    if (m && /^\d{4}-\d{2}$/.test(m)) setMonth(m);
  });
  const qMatch = (e: Employee) => matches(q, e.name, e.role, e.phone);
  const openAdvance = (a: Advance | 'new', employeeId?: string) => setAdv(a === 'new' ? { employeeId } : { advance: a });

  const machinesById = useMemo(() => byId(db.machines), [db.machines]);
  const employeesById = useMemo(() => byId(db.employees), [db.employees]);
  const totals = useMemo(() => employeeMonth(db, month), [db, month]);
  const inMonth = db.stitches.filter((s) => s.date.slice(0, 7) === month);
  const monthStitches = inMonth.reduce((s, x) => s + x.stitches, 0);

  /* ---------- employees list ---------- */
  const t = (e: Employee) => totals.get(e.id)!;
  const people = db.employees
    .filter((e) => (e.active || t(e).shifts > 0) && matches(q, e.name, e.role, e.phone, e.machineId ? machinesById.get(e.machineId)?.name : ''))
    .sort((a, b) => t(b).stitches - t(a).stitches || a.name.localeCompare(b.name));
  const peopleCols: Col<Employee>[] = [
    { label: 'Name', cell: (e) => <span className="strong">{e.name}{e.active ? '' : <span className="muted"> (left)</span>}</span> },
    { label: 'Work', cell: (e) => <span className="muted">{e.role}</span> },
    { label: 'Pay', cell: (e) => (e.payType ? <span className="nowrap">{rateText(e.payType, e.payRate ?? 0)}</span> : <span className="text-danger small">not set</span>) },
    { label: 'Usual machine', cell: (e) => (e.machineId ? `${machinesById.get(e.machineId)?.name}${e.shift ? ` · ${SHIFT_LABEL[e.shift]}` : ''}` : <span className="muted">—</span>) },
    { label: 'Stitches this month', num: true, cell: (e) => <span className="strong">{num(t(e).stitches)}</span>, total: (l) => num(l.reduce((s, e) => s + t(e).stitches, 0)) },
    { label: 'Shifts', num: true, cell: (e) => num(t(e).shifts) },
    { label: 'Present', num: true, cell: (e) => num(t(e).present) },
    { label: 'Late', num: true, cell: (e) => (t(e).late ? <span className="strong">{t(e).late}</span> : <span className="muted">—</span>) },
    { label: 'Off', num: true, cell: (e) => (t(e).off ? <span className="strong">{t(e).off}</span> : <span className="muted">—</span>) },
    { label: 'Absent', num: true, cell: (e) => (t(e).leave ? <span className="text-danger strong">{t(e).leave}</span> : <span className="muted">—</span>) },
  ];

  /* ---------- daily production grid, like the PRODUCTION sheet ---------- */
  const machines = db.machines.filter((m) => m.active || inMonth.some((s) => s.machineId === m.id));
  const slots = machines.flatMap((m) => SHIFTS.map((shift) => ({ key: `${m.id}|${shift}`, machineId: m.id, shift, label: `${m.name} ${SHIFT_LABEL[shift]}` })));
  const bySlot = new Map(inMonth.map((s) => [`${s.date}|${s.machineId}|${s.shift}`, s]));
  const dayRows = monthDays(month).map((id) => ({ id }));
  const dayTotal = (d: string) => inMonth.filter((s) => s.date === d).reduce((s, x) => s + x.stitches, 0);
  const prodCols: Col<{ id: string }>[] = [
    { label: 'Date', cell: (r) => <span className="nowrap strong">{fmtShort(r.id)} <span className="muted small">{dayName(r.id)}</span></span> },
    ...slots.map((sl) => ({
      label: sl.label,
      num: true,
      cell: (r: { id: string }) => {
        const s = bySlot.get(`${r.id}|${sl.machineId}|${sl.shift}`);
        if (!s) return <span className="muted">—</span>;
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

  /* ---------- attendance grid ---------- */
  const marks = new Map(db.attendance.filter((a) => a.date.slice(0, 7) === month).map((a) => [`${a.date}|${a.employeeId}`, a.status]));
  const attStaff = people.filter((e) => e.active || t(e).present + t(e).late + t(e).leave > 0).sort((a, b) => a.name.localeCompare(b.name));
  const attCols: Col<{ id: string }>[] = [
    { label: 'Date', cell: (r) => <span className="nowrap strong">{fmtShort(r.id)} <span className="muted small">{dayName(r.id)}</span></span> },
    ...attStaff.map((e) => ({
      label: e.name,
      cell: (r: { id: string }) => {
        const st = marks.get(`${r.id}|${e.id}`);
        return st ? <span className={`mark ${st.toLowerCase()}`} title={ATTENDANCE_LABEL[st]}>{MARK[st]}</span> : <span className="muted">—</span>;
      },
    })),
  ];

  const exportCSV = () => {
    if (tab === 'payroll') return payrollCSV(db, month);
    if (tab === 'advances')
      return downloadCSV(
        `advances-${month}.csv`,
        ['Date', 'Name', 'Amount', 'Paid by', 'Note'],
        db.advances.filter((a) => a.date.slice(0, 7) === month).sort((a, b) => a.date.localeCompare(b.date)).map((a) => [a.date, employeesById.get(a.employeeId)?.name ?? '', a.amount, a.method ?? '', a.note ?? '']),
      );
    if (tab === 'people')
      return downloadCSV(
        `employees-${month}.csv`,
        ['Name', 'Work', 'Stitches', 'Shifts', 'Day shifts', 'Night shifts', 'Present', 'Late', 'Off (paid)', 'Absent'],
        people.map((e) => [e.name, e.role ?? '', t(e).stitches, t(e).shifts, t(e).day, t(e).night, t(e).present, t(e).late, t(e).off, t(e).leave]),
      );
    if (tab === 'production')
      return downloadCSV(
        `stitch-production-${month}.csv`,
        ['Date', 'Machine', 'Shift', 'Operator', 'Design / code', 'Stitches'],
        [...inMonth]
          .sort((a, b) => a.date.localeCompare(b.date) || (machinesById.get(a.machineId)?.name ?? '').localeCompare(machinesById.get(b.machineId)?.name ?? '') || a.shift.localeCompare(b.shift))
          .map((s) => [s.date, machinesById.get(s.machineId)?.name ?? '', SHIFT_LABEL[s.shift], (s.employeeId ? employeesById.get(s.employeeId)?.name : 'No operator (not paid)') ?? '', s.design ?? '', s.stitches]),
      );
    downloadCSV(
      `attendance-${month}.csv`,
      ['Date', ...attStaff.map((e) => e.name)],
      [...dayRows].reverse().map((r) => [r.id, ...attStaff.map((e) => { const st = marks.get(`${r.id}|${e.id}`); return st ? ATTENDANCE_LABEL[st] : ''; })]),
    );
  };

  return (
    <>
      <PageHeader
        title="Employees"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn" onClick={() => setForm('new')}><UserPlus size={16} /> Add employee</button>
            <button className="btn" onClick={() => openAdvance('new')}><HandCoins size={16} /> Add advance</button>
            <button className="btn btn-primary" onClick={() => setDay(today())}><CalendarPlus size={16} /> Daily entry</button>
          </>
        }
      />
      <p className="page-intro">Staff: stitches per machine and shift, attendance, advances and the month’s pay sheet. Use “Daily entry” to fill one day; click any date to correct it.</p>
      <div className="toolbar">
        <Chips
          options={[
            { id: 'people' as Tab, label: 'Employees' },
            { id: 'production' as Tab, label: 'Daily production' },
            { id: 'attendance' as Tab, label: 'Attendance' },
            { id: 'advances' as Tab, label: 'Advances' },
            { id: 'payroll' as Tab, label: 'Payroll' },
          ]}
          value={tab}
          onChange={setTab}
        />
        <span className="spacer" />
        <div className="month-pick">
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={18} /></button>
          <strong>{fmtMonth(month)}</strong>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="toolbar">
        {tab !== 'production' && <SearchBox value={q} onChange={setQ} placeholder="Search employee…" />}
        <span className="summary">
          {fmtMonth(month)}: <b>{num(monthStitches)}</b> stitches
          {tab === 'production' && <> · figures in thousands (445 = 445,000)</>}
          {tab === 'attendance' && <> · P present · L late · Off paid day off · X absent (not paid)</>}
        </span>
      </div>
      {tab === 'people' && <Sheet cols={peopleCols} rows={people} onRowClick={(e) => setOpen(e.id)} empty="No employees yet — click “Add employee”." />}
      {tab === 'production' && <Sheet cols={prodCols} rows={dayRows} onRowClick={(r) => setDay(r.id)} numbered={false} dense empty="Nothing for this month." />}
      {tab === 'attendance' && <Sheet cols={attCols} rows={dayRows} onRowClick={(r) => setDay(r.id)} numbered={false} dense empty="Nothing for this month." />}
      {tab === 'advances' && <AdvancesView month={month} q={qMatch} onOpen={(a) => openAdvance(a)} />}
      {tab === 'payroll' && <PayrollView month={month} q={qMatch} onOpen={setPay} />}
      {pay && <PayrollForm key={pay + month} employeeId={pay} month={month} onClose={() => setPay(null)} onAdvance={openAdvance} />}
      {adv && <AdvanceForm advance={adv.advance} employeeId={adv.employeeId} onClose={() => setAdv(null)} />}

      {open && <EmployeeMonthView employeeId={open} month={month} onClose={() => setOpen(null)} onDay={setDay} onEdit={setForm} onPay={(id) => { setOpen(null); setPay(id); }} />}
      {day && <DailyEntry date={day} onClose={() => setDay(null)} />}
      {form && <EmployeeForm employee={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </>
  );
}

/** One operator's month: every day worked, with attendance */
function EmployeeMonthView({ employeeId, month, onClose, onDay, onEdit, onPay }: { employeeId: string; month: string; onClose: () => void; onDay: (d: string) => void; onEdit: (e: Employee) => void; onPay: (id: string) => void }) {
  const db = useStore();
  const emp = db.employees.find((e) => e.id === employeeId);
  const machinesById = byId(db.machines);
  if (!emp) return null;
  const sum = employeeMonth(db, month).get(emp.id)!;
  const pay = payFor(db, emp, month);

  type Row = { id: string; date: string; machine: string; shift: string; design: string; stitches?: number; status?: AttendanceStatus };
  const marks = new Map(db.attendance.filter((a) => a.employeeId === emp.id && a.date.slice(0, 7) === month).map((a) => [a.date, a.status]));
  const work = db.stitches.filter((s) => s.employeeId === emp.id && s.date.slice(0, 7) === month);
  const rows: Row[] = work.map((s) => ({ id: s.id, date: s.date, machine: machinesById.get(s.machineId)?.name ?? '?', shift: SHIFT_LABEL[s.shift], design: s.design ?? '', stitches: s.stitches, status: marks.get(s.date) }));
  // days with only attendance (leave etc.)
  for (const [date, status] of marks) if (!work.some((s) => s.date === date)) rows.push({ id: `m-${date}`, date, machine: '', shift: '', design: '', status });
  rows.sort((a, b) => a.date.localeCompare(b.date));

  return (
    <Modal
      title={`${emp.name} — ${fmtMonth(month)}`}
      onClose={onClose}
      width={820}
      footer={
        <>
          <button className="btn btn-ghost" onClick={() => onEdit(emp)}><Pencil size={14} /> Edit employee</button>
          <button className="btn btn-ghost" onClick={() => onPay(emp.id)}><HandCoins size={14} /> Pay for the month</button>
          <span className="spacer" />
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      <div className="calc" style={{ marginBottom: 12 }}>
        <div><span>Total stitches</span><strong className="text-green">{num(sum.stitches)}</strong></div>
        <div><span>Shifts (day / night)</span><strong>{sum.shifts} ({sum.day} / {sum.night})</strong></div>
        <div><span>Present</span><strong>{sum.present}</strong></div>
        <div><span>Late</span><strong>{sum.late}</strong></div>
        <div><span>Off / absent</span><strong>{sum.off} / {sum.leave}</strong></div>
        <div><span>Net payable</span><strong className={pay.net < 0 ? 'text-danger' : ''}>{pay.payType ? num(pay.net) : '—'}</strong></div>
      </div>
      <Sheet
        cols={[
          { label: 'Date', cell: (r: Row) => <span className="nowrap">{fmtShort(r.date)} <span className="muted small">{dayName(r.date)}</span></span> },
          { label: 'Machine', cell: (r: Row) => <span className="strong">{r.machine}</span> },
          { label: 'Shift', cell: (r: Row) => r.shift },
          { label: 'Design / code', cell: (r: Row) => r.design },
          { label: 'Stitches', num: true, cell: (r: Row) => (r.stitches !== undefined ? num(r.stitches) : <span className="muted">—</span>), total: (l: Row[]) => num(l.reduce((s, r) => s + (r.stitches ?? 0), 0)) },
          { label: 'Attendance', cell: (r: Row) => (r.status ? <span className={`mark ${r.status.toLowerCase()}`}>{ATTENDANCE_LABEL[r.status]}</span> : <span className="muted">—</span>) },
        ]}
        rows={rows}
        onRowClick={(r) => onDay(r.date)}
        empty="Nothing recorded this month."
      />
    </Modal>
  );
}
