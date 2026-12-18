import { useMemo, useState } from 'react';
import { CalendarCheck, ChevronLeft, ChevronRight, ClipboardCheck, Download, HandCoins, Pencil, Factory, UserPlus, Users, Wallet } from 'lucide-react';
import { AdvanceSheet } from '../components/advanceSheet';
import { Modal, PageHeader, SearchBox, Sheet, type Col } from '../components/ui';
import { DailyEntry, EmployeeForm } from '../components/staffForms';
import { AllMachinesGrid } from '../components/staffDays';
import { ProductionView } from '../components/machineSheet';
import { AttendanceView } from '../components/attendance';
import { dayName } from '../lib/days';
import { useStore } from '../store/store';
import { ATTENDANCE_LABEL, SHIFT_LABEL, byId, employeeMonth } from '../store/selectors';
import { addMonths, currentMonth, fmtMonth, fmtShort, matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Advance, AttendanceStatus, Employee } from '../types';
import { AdvanceForm, PayrollForm, PayrollView, payrollCSV } from '../components/payroll';
import { bonusRulesOf, bonusRulesText, payFor, rateText } from '../store/payroll';

/** Laid out like the factory's Excel sheet: production per machine (dates 1–31), attendance, pay, staff. */
type View = 'production' | 'attendance' | 'pay' | 'advances' | 'people';
const VIEWS: { id: View; label: string; hint: string; icon: typeof Factory }[] = [
  { id: 'production', label: 'Production', hint: 'Stitches per machine, dates 1–31', icon: Factory },
  { id: 'attendance', label: 'Attendance', hint: 'P / X / Off for the month', icon: ClipboardCheck },
  { id: 'pay', label: 'Month pay', hint: 'Who gets how much', icon: Wallet },
  { id: 'advances', label: 'Advances', hint: 'NAME · ADV line by line', icon: HandCoins },
  { id: 'people', label: 'Staff list', hint: 'Names, work and pay rates', icon: Users },
];
/** Old links (?tab=payroll from Monthly Profit, etc.) still land in the right place */
const FROM_TAB: Record<string, View> = { days: 'production', production: 'production', attendance: 'attendance', pay: 'pay', payroll: 'pay', advances: 'advances', adv: 'advances', people: 'people' };

export default function EmployeesPage() {
  const db = useStore();
  const [view, setView] = useState<View>('production');
  const [month, setMonth] = useState(currentMonth());
  const [q, setQ] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<Employee | 'new' | null>(null);
  const [pay, setPay] = useState<string | null>(null);
  const [adv, setAdv] = useState<{ advance?: Advance; employeeId?: string } | null>(null);
  useLinkParams(['open', 'tab', 'month'], (p) => {
    setOpen(p.get('open'));
    const v = FROM_TAB[p.get('tab') ?? ''];
    if (v) setView(v);
    const m = p.get('month');
    if (m && /^\d{4}-\d{2}$/.test(m)) setMonth(m);
  });
  const qMatch = (e: Employee) => matches(q, e.name, e.role, e.phone);
  const openAdvance = (a: Advance | 'new', employeeId?: string) => setAdv(a === 'new' ? { employeeId } : { advance: a });
  const thisMonth = month === currentMonth();
  const monthAdvances = db.advances.filter((a) => a.date.slice(0, 7) === month);

  return (
    <>
      <PageHeader
        title="Staff"
        actions={
          <button className="btn" onClick={() => setDay(today())} title="All machines and attendance of one day on one screen">
            <CalendarCheck size={16} /> Enter one day
          </button>
        }
      />

      <div className="staff-steps" role="tablist" aria-label="Staff">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>
            <v.icon size={18} />
            <span>
              <b>{v.label}</b>
              <small>{v.hint}</small>
            </span>
          </button>
        ))}
      </div>

      <div className="toolbar">
        <div className="month-pick">
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={18} /></button>
          <strong>{fmtMonth(month)}</strong>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight size={18} /></button>
        </div>
        {!thisMonth && <button className="btn btn-ghost" onClick={() => setMonth(currentMonth())}>Back to this month</button>}
        {(view === 'pay' || view === 'advances' || view === 'people') && <SearchBox value={q} onChange={setQ} placeholder="Search name…" />}
        <span className="spacer" />
        {view === 'pay' && <button className="btn" onClick={() => openAdvance('new')}><HandCoins size={16} /> Give advance</button>}
        {view === 'people' && <button className="btn" onClick={() => setForm('new')}><UserPlus size={16} /> Add person</button>}
        {view === 'pay' && <button className="btn btn-ghost" onClick={() => payrollCSV(db, month)} title="Download the pay sheet"><Download size={16} /> Excel</button>}
        {view === 'people' && <PeopleCSV month={month} />}
      </div>

      {view === 'production' && <ProductionView month={month} onPay={setPay} onAll={<AllMachinesGrid month={month} onDay={setDay} />} />}
      {view === 'attendance' && <AttendanceView month={month} />}

      {view === 'pay' && (
        <>
          <PayrollView month={month} q={qMatch} onOpen={setPay} />
          <p className="pf-note">
            Advances in {fmtMonth(month)}: <b>{money(monthAdvances.reduce((s, a) => s + a.amount, 0))}</b> in {monthAdvances.length} {monthAdvances.length === 1 ? 'line' : 'lines'} — already taken off each person above.{' '}
            <button type="button" className="link-btn" onClick={() => setView('advances')}>Open the Advances sheet</button>
          </p>
        </>
      )}

      {view === 'advances' && <AdvanceSheet month={month} q={qMatch} onPay={setPay} />}

      {view === 'people' && <PeopleView month={month} q={q} onOpen={setOpen} />}

      {/* later dialogs open on top of earlier ones */}
      {open && <PersonMonth employeeId={open} month={month} onClose={() => setOpen(null)} onDay={setDay} onEdit={setForm} onAdvance={(id) => openAdvance('new', id)} onPay={(id) => { setOpen(null); setPay(id); }} />}
      {pay && <PayrollForm key={pay + month} employeeId={pay} month={month} onClose={() => setPay(null)} onAdvance={openAdvance} />}
      {adv && <AdvanceForm advance={adv.advance} employeeId={adv.employeeId} onClose={() => setAdv(null)} />}
      {day && <DailyEntry date={day} onClose={() => setDay(null)} />}
      {form && <EmployeeForm employee={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </>
  );
}

/** Who works here, how they are paid, and what they did this month */
function PeopleView({ month, q, onOpen }: { month: string; q: string; onOpen: (id: string) => void }) {
  const db = useStore();
  const machinesById = useMemo(() => byId(db.machines), [db.machines]);
  const totals = useMemo(() => employeeMonth(db, month), [db, month]);
  const t = (e: Employee) => totals.get(e.id)!;
  const people = db.employees
    .filter((e) => (e.active || t(e).shifts + t(e).present + t(e).late + t(e).off + t(e).leave > 0) && matches(q, e.name, e.role, e.phone))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const unset = people.filter((e) => e.active && !e.payType);

  const cols: Col<Employee>[] = [
    { label: 'Name', cell: (e) => <span className="strong nowrap">{e.name}{e.active ? '' : <span className="muted"> (left)</span>}</span> },
    { label: 'Work', cell: (e) => <span className="muted">{e.role}</span> },
    { label: 'Pay rate', cell: (e) => (e.payType ? <span className="nowrap">{rateText(e.payType, e.payRate ?? 0)}{e.payType === 'STITCH' && <small className="muted staff-bonus">Bonus: {bonusRulesText(bonusRulesOf(e))}</small>}</span> : <span className="text-danger small">not set — click to set</span>) },
    { label: 'Usual machine', phoneHide: true, cell: (e) => (e.machineId ? `${machinesById.get(e.machineId)?.name}${e.shift ? ` · ${SHIFT_LABEL[e.shift]}` : ''}` : <span className="muted">—</span>) },
    { label: 'Stitches', num: true, cell: (e) => (t(e).stitches ? <span className="strong">{num(t(e).stitches)}</span> : <span className="muted">—</span>), total: (l) => num(l.reduce((s, e) => s + t(e).stitches, 0)) },
    { label: 'Present', num: true, cell: (e) => num(t(e).present + t(e).late) },
    { label: 'Off (paid)', num: true, cell: (e) => (t(e).off ? t(e).off : <span className="muted">—</span>) },
    { label: 'Absent', num: true, cell: (e) => (t(e).leave ? <span className="text-danger strong">{t(e).leave}</span> : <span className="muted">—</span>) },
  ];
  return (
    <>
      {unset.length > 0 && <p className="xp-warn" style={{ margin: '0 0 10px' }}>Pay rate not set for {unset.map((e) => e.name).join(', ')} — click the name to set it.</p>}
      <Sheet cols={cols} rows={people} onRowClick={(e) => onOpen(e.id)} empty="No staff yet — click “Add person”." />
      <p className="pf-note">Click a name to see their month, edit their details, give an advance or pay them. Someone who left: open them, Edit, and switch “Working here” off — their old records stay.</p>
    </>
  );
}

function PeopleCSV({ month }: { month: string }) {
  const db = useStore();
  const exportCSV = () => {
    const totals = employeeMonth(db, month);
    const people = db.employees.filter((e) => e.active || (totals.get(e.id)?.shifts ?? 0) > 0);
    downloadCSV(
      `employees-${month}.csv`,
      ['Name', 'Work', 'Pay', 'Stitches', 'Shifts', 'Day shifts', 'Night shifts', 'Present', 'Late', 'Off (paid)', 'Absent'],
      people.map((e) => {
        const t = totals.get(e.id)!;
        return [e.name, e.role ?? '', rateText(e.payType, e.payRate ?? 0), t.stitches, t.shifts, t.day, t.night, t.present, t.late, t.off, t.leave];
      }),
    );
  };
  return <button className="btn btn-ghost" onClick={exportCSV} title="Download the staff list"><Download size={16} /> Excel</button>;
}

/** One person's month: pay so far and every day worked */
function PersonMonth({ employeeId, month, onClose, onDay, onEdit, onAdvance, onPay }: { employeeId: string; month: string; onClose: () => void; onDay: (d: string) => void; onEdit: (e: Employee) => void; onAdvance: (id: string) => void; onPay: (id: string) => void }) {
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
  // days with only attendance (helpers, leave etc.)
  for (const [date, status] of marks) if (!work.some((s) => s.date === date)) rows.push({ id: `m-${date}`, date, machine: '', shift: '', design: '', status });
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const stitcher = emp.payType === 'STITCH' || work.length > 0;

  return (
    <Modal
      title={`${emp.name} — ${fmtMonth(month)}`}
      onClose={onClose}
      width={820}
      footer={
        <>
          <button className="btn btn-ghost" onClick={() => onEdit(emp)}><Pencil size={14} /> Edit details</button>
          <button className="btn btn-ghost" onClick={() => onAdvance(emp.id)}><HandCoins size={14} /> Give advance</button>
          <span className="spacer" />
          <button className="btn btn-primary" onClick={() => onPay(emp.id)}><Wallet size={14} /> Month pay</button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>{[emp.role, emp.payType ? rateText(emp.payType, emp.payRate ?? 0) : 'pay rate not set', emp.phone].filter(Boolean).join(' · ')}</p>
      <div className="calc" style={{ marginBottom: 12 }}>
        {stitcher && <div><span>Stitches</span><strong className="text-green">{num(sum.stitches)}</strong></div>}
        {stitcher && <div><span>Shifts (day / night)</span><strong>{sum.shifts} ({sum.day} / {sum.night})</strong></div>}
        <div><span>Present</span><strong>{sum.present + sum.late}{sum.late ? <small className="muted"> ({sum.late} late)</small> : null}</strong></div>
        <div><span>Off (paid) / absent</span><strong>{sum.off} / {sum.leave}</strong></div>
        <div><span>Advances</span><strong>{num(pay.advances)}</strong></div>
        <div><span>{pay.paid ? 'Paid' : 'To pay so far'}</span><strong className={pay.net < 0 ? 'text-danger' : ''}>{pay.payType ? money(pay.net) : '—'}</strong></div>
      </div>
      <Sheet
        cols={[
          { label: 'Date', primary: true, cell: (r: Row) => <span className="nowrap">{fmtShort(r.date)} <span className="muted small">{dayName(r.date)}</span></span> },
          { label: 'Attendance', cell: (r: Row) => (r.status ? <span className={`mark ${r.status.toLowerCase()}`}>{ATTENDANCE_LABEL[r.status]}</span> : <span className="muted">—</span>) },
          ...(stitcher
            ? [
                { label: 'Machine', cell: (r: Row) => (r.machine ? <span className="strong">{r.machine} <span className="muted">{r.shift}</span></span> : '') },
                { label: 'Design / code', phoneHide: true, cell: (r: Row) => r.design },
                { label: 'Stitches', num: true, cell: (r: Row) => (r.stitches !== undefined ? num(r.stitches) : <span className="muted">—</span>), total: (l: Row[]) => num(l.reduce((s, r) => s + (r.stitches ?? 0), 0)) },
              ]
            : []),
        ]}
        rows={rows}
        onRowClick={(r) => onDay(r.date)}
        empty="Nothing recorded this month."
      />
    </Modal>
  );
}
