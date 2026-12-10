// Stitch production the way the factory's Excel sheet has it: one machine at a time,
// Day and Night side by side, dates 1 to 30/31 down the page. Every cell saves as you leave it.

import { useMemo, useRef, useState } from 'react';
import { Chips } from './ui';
import { notify } from './ui/toast';
import { MAX_THOUSANDS, NO_OP, fromThousands, toThousands } from './staffForms';
import { allDays, dayName } from '../lib/days';
import { useStore } from '../store/store';
import { SHIFTS, SHIFT_LABEL, stitchId } from '../store/selectors';
import { payFor } from '../store/payroll';
import { fmtMonth, money, num, today } from '../lib/format';
import type { Shift, StitchEntry } from '../types';

/** Typed but not yet saved values of one cell row (date + shift) */
interface Edit {
  op?: string;
  design?: string;
  k?: string; // stitches in thousands, as typed
}

/** Machine picker + the month sheet of the picked machine (or every machine at a glance) */
export function ProductionView({ month, onPay, onAll }: { month: string; onPay: (employeeId: string) => void; onAll: React.ReactNode }) {
  const db = useStore();
  const machines = db.machines.filter((m) => m.active || db.stitches.some((s) => s.machineId === m.id && s.date.slice(0, 7) === month));
  const [pick, setPick] = useState<string>(machines[0]?.id ?? 'all');
  const current = pick === 'all' || machines.some((m) => m.id === pick) ? pick : (machines[0]?.id ?? 'all');
  if (!machines.length) return <p className="muted">Add machines first (Settings).</p>;
  return (
    <>
      <div className="toolbar">
        <Chips options={[...machines.map((m) => ({ id: m.id, label: m.name })), { id: 'all', label: 'All machines' }]} value={current} onChange={setPick} />
      </div>
      {current === 'all' ? onAll : <MachineMonth key={current + month} machineId={current} month={month} onPay={onPay} />}
    </>
  );
}

function MachineMonth({ machineId, month, onPay }: { machineId: string; month: string; onPay: (employeeId: string) => void }) {
  const db = useStore();
  const machine = db.machines.find((m) => m.id === machineId)!;
  const days = allDays(month);
  const t = today();
  const [edit, setEdit] = useState<Record<string, Edit>>({});
  const [showDesign, setShowDesign] = useState(false);
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const table = useRef<HTMLTableElement>(null);

  const saved = useMemo(() => {
    const m = new Map<string, StitchEntry>();
    for (const s of db.stitches) if (s.machineId === machineId && s.date.slice(0, 7) === month) m.set(`${s.date}|${s.shift}`, s);
    return m;
  }, [db.stitches, machineId, month]);

  /* operator shown on an empty row: whoever ran this shift last, else the person whose usual place it is */
  const suggested = useMemo(() => {
    const out = new Map<string, string>();
    for (const shift of SHIFTS) {
      const usual = db.employees.find((e) => e.active && e.machineId === machineId && e.shift === shift)?.id ?? '';
      const before = db.stitches
        .filter((s) => s.machineId === machineId && s.shift === shift && s.date < `${month}-01`)
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      let last = before ? (before.employeeId ?? NO_OP) : usual;
      for (const d of days) {
        const s = saved.get(`${d}|${shift}`);
        if (s) last = s.employeeId ?? NO_OP;
        else out.set(`${d}|${shift}`, last);
      }
    }
    return out;
  }, [db.stitches, db.employees, saved, machineId, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = db.employees.filter((e) => e.active || [...saved.values()].some((s) => s.employeeId === e.id)).sort((a, b) => a.name.localeCompare(b.name));
  const designs = useMemo(() => [...new Set([...db.stitches.map((s) => s.design ?? ''), ...db.orders.map((o) => o.design)].filter(Boolean))].sort(), [db.stitches, db.orders]);

  const view = (key: string) => {
    const s = saved.get(key);
    const e = edit[key] ?? {};
    return {
      op: e.op ?? (s ? (s.employeeId ?? NO_OP) : (suggested.get(key) ?? '')),
      opSuggested: e.op === undefined && !s,
      design: e.design ?? s?.design ?? '',
      k: e.k ?? (s ? String(toThousands(s.stitches)) : ''),
    };
  };
  const setCell = (key: string, patch: Edit) => setEdit((x) => ({ ...x, [key]: { ...x[key], ...patch } }));
  const clear = (key: string) => {
    setEdit((x) => {
      const { [key]: _, ...rest } = x;
      return rest;
    });
    setBad((x) => ({ ...x, [key]: false }));
  };

  /** Save one date + shift once the stitches are typed and an operator is chosen */
  const commit = (date: string, shift: Shift, patch: Edit = {}) => {
    const key = `${date}|${shift}`;
    const s = saved.get(key);
    const v = { ...view(key), ...patch };
    const label = `${machine.name} ${SHIFT_LABEL[shift]}, ${Number(date.slice(8))} ${fmtMonth(month)}`;
    if (v.k.trim() === '') {
      if (s) db.remove('stitches', s.id);
      clear(key);
      return;
    }
    const k = Number(v.k);
    if (!Number.isFinite(k) || k < 0) {
      setBad((x) => ({ ...x, [key]: true }));
      return notify(`${label}: stitches must be a number`, 'error');
    }
    if (k >= MAX_THOUSANDS) {
      setBad((x) => ({ ...x, [key]: true }));
      return notify(`${label}: type stitches in thousands — 445 means 445,000`, 'error');
    }
    if (!v.op) {
      setBad((x) => ({ ...x, [key]: true }));
      return notify(`${label}: choose the operator (or “No operator”)`, 'error');
    }
    const rec: StitchEntry = {
      id: s?.id ?? stitchId(date, machineId, shift),
      date,
      machineId,
      shift,
      employeeId: v.op === NO_OP ? undefined : v.op,
      design: v.design.trim() || undefined,
      stitches: fromThousands(k),
      note: s?.note,
    };
    if (!s || s.employeeId !== rec.employeeId || (s.design ?? undefined) !== rec.design || s.stitches !== rec.stitches) db.save('stitches', rec);
    clear(key);
  };

  /* Enter / arrow keys move up and down the column, like Excel */
  const move = (ev: React.KeyboardEvent<HTMLElement>, row: number, col: number) => {
    const to = ev.key === 'Enter' || ev.key === 'ArrowDown' ? row + 1 : ev.key === 'ArrowUp' ? row - 1 : null;
    if (to === null) return;
    const next = table.current?.querySelector<HTMLElement>(`[data-nav="${to}-${col}"]`);
    if (next) {
      ev.preventDefault();
      next.focus();
      if (next instanceof HTMLInputElement) next.select();
    } else if (ev.key === 'Enter') (ev.target as HTMLElement).blur();
  };

  const sum = (shift?: Shift) => [...saved.values()].filter((s) => !shift || s.shift === shift).reduce((a, s) => a + s.stitches, 0);
  const filledDays = new Set([...saved.values()].map((s) => s.date)).size;
  const daysSoFar = days.filter((d) => d <= t).length;

  /* operators on this machine this month, with their pay so far (all machines) */
  const ops = [...new Set([...saved.values()].map((s) => s.employeeId).filter(Boolean) as string[])]
    .map((id) => db.employees.find((e) => e.id === id))
    .filter((e) => e !== undefined)
    .map((e) => ({ e, here: [...saved.values()].filter((s) => s.employeeId === e.id).reduce((a, s) => a + s.stitches, 0), pay: payFor(db, e, month) }))
    .sort((a, b) => b.here - a.here);

  const cellsFor = (d: string, shift: Shift, row: number) => {
    const key = `${d}|${shift}`;
    const v = view(key);
    const col = shift === 'DAY' ? 0 : 1;
    return (
      <>
        <td className="phone-only ms-lbl">{SHIFT_LABEL[shift]}</td>
        <td className={`ms-op ${shift === 'NIGHT' ? 'ms-gap' : ''}`} data-label={`${SHIFT_LABEL[shift]} operator`}>
          <select
            className={`input ${v.opSuggested ? 'suggest' : ''}`}
            value={v.op}
            aria-label={`${SHIFT_LABEL[shift]} operator, ${Number(d.slice(8))}`}
            onChange={(e) => (v.k.trim() ? commit(d, shift, { op: e.target.value }) : setCell(key, { op: e.target.value }))}
          >
            <option value="">—</option>
            <option value={NO_OP}>No operator (not paid)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </td>
        {showDesign && (
          <td data-label={`${SHIFT_LABEL[shift]} design`}>
            <input className="input" list="ms-designs" value={v.design} onChange={(e) => setCell(key, { design: e.target.value })} onBlur={() => edit[key]?.design !== undefined && commit(d, shift)} />
          </td>
        )}
        <td className="ms-st" data-label={`${SHIFT_LABEL[shift]} stitches (000)`}>
          <input
            className={`input num-in ${bad[key] ? 'bad' : ''}`}
            type="text"
            inputMode="decimal"
            data-nav={`${row}-${col}`}
            aria-label={`${SHIFT_LABEL[shift]} stitches in thousands, ${Number(d.slice(8))}`}
            value={v.k}
            onChange={(e) => setCell(key, { k: e.target.value.replace(/[^\d.]/g, '') })}
            onBlur={() => edit[key]?.k !== undefined && commit(d, shift)}
            onKeyDown={(e) => move(e, row, col)}
          />
        </td>
      </>
    );
  };

  return (
    <>
      <div className="pay-totals">
        <div><span>{machine.name} — Day shift</span><strong>{num(sum('DAY'))}</strong></div>
        <div><span>{machine.name} — Night shift</span><strong>{num(sum('NIGHT'))}</strong></div>
        <div><span>{machine.name} — whole month</span><strong>{num(sum())}</strong></div>
        <div><span>Days entered</span><strong>{filledDays}<small> of {daysSoFar} so far</small></strong></div>
      </div>
      <div className="toolbar" style={{ margin: '4px 0 8px' }}>
        <span className="muted small">Type stitches in thousands (445 = 445,000) and press Enter to go down. Each cell saves by itself. Grey names are suggestions from the day before.</span>
        <span className="spacer" />
        <label className="check small"><input type="checkbox" checked={showDesign} onChange={(e) => setShowDesign(e.target.checked)} /> Design column</label>
      </div>
      <datalist id="ms-designs">
        {designs.map((d) => <option key={d} value={d} />)}
      </datalist>
      <div className="sheet-wrap">
        <table ref={table} className="sheet no-rn entry-grid msheet">
          <thead>
            <tr className="ms-group">
              <th />
              <th colSpan={showDesign ? 3 : 2}>{machine.name} Day</th>
              <th colSpan={showDesign ? 3 : 2} className="ms-gap">{machine.name} Night</th>
              <th />
            </tr>
            <tr>
              <th>Date</th>
              <th>Operator</th>
              {showDesign && <th>Design</th>}
              <th className="num">Stitches (000)</th>
              <th className="ms-gap">Operator</th>
              {showDesign && <th>Design</th>}
              <th className="num">Stitches (000)</th>
              <th className="num">Day total</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d, row) => {
              const total = SHIFTS.reduce((a, sh) => a + (saved.get(`${d}|${sh}`)?.stitches ?? 0), 0);
              const wd = dayName(d);
              return (
                <tr key={d} className={`${d === t ? 'ms-today' : ''} ${d > t ? 'ms-future' : ''} ${wd === 'Sun' ? 'ms-sun' : ''}`}>
                  <td className="cell-primary ms-date" data-label="Date"><b>{Number(d.slice(8))}</b> <span className="muted small">{wd}{d === t ? ' · today' : ''}</span></td>
                  {cellsFor(d, 'DAY', row)}
                  {cellsFor(d, 'NIGHT', row)}
                  <td className="num ms-total" data-label="Day total">{total ? <b>{num(total)}</b> : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="cell-primary" data-label="">Total</td>
              <td data-label="Day shift" colSpan={showDesign ? 3 : 2} className="num"><b>{num(sum('DAY'))}</b></td>
              <td data-label="Night shift" colSpan={showDesign ? 3 : 2} className="num ms-gap"><b>{num(sum('NIGHT'))}</b></td>
              <td data-label="Month" className="num"><b>{num(sum())}</b></td>
            </tr>
          </tfoot>
        </table>
      </div>

      {ops.length > 0 && (
        <section className="ms-ops">
          <h3 className="section-title">Operators on {machine.name} in {fmtMonth(month)} <span className="muted small">· pay so far is for all machines; click to see the working or give an advance</span></h3>
          <div className="ms-op-cards">
            {ops.map(({ e, here, pay }) => (
              <button key={e.id} type="button" className="ms-op-card" onClick={() => onPay(e.id)}>
                <b>{e.name}</b>
                <span>{num(here)} stitches here{pay.stitches !== here ? ` · ${num(pay.stitches)} in all` : ''}</span>
                <span>Earned so far <b>{money(pay.gross)}</b> · advances {num(pay.advances)}</span>
                <span>To pay now <b className={pay.net < 0 ? 'text-danger' : ''}>{money(pay.net)}</b></span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
