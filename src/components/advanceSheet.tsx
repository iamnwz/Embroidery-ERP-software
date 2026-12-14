// Advances register of one month, laid out like the factory's Excel sheet:
//   #  ·  NAME  ·  ADV  ·  date  ·  note  ·  ✓
// Every line is a row of staff_advances, so Month pay (deduction and carry-forward) and the yearly
// Excel pick it up with no extra step. Typing goes down the sheet: pick a name, type the amount,
// press Enter — the line is saved and the cursor is back on a new name.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Trash2 } from 'lucide-react';
import { Chips, confirmAction } from './ui';
import { notify } from './ui/toast';
import { useStore } from '../store/store';
import { fmtMonth, fmtShort, money, num, today, uid } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { Advance, Employee } from '../types';

type Show = 'all' | 'open' | 'done';
type Nav = (ev: React.KeyboardEvent<HTMLElement>, row: number, col: number) => void;
const NEW = 'new';

/** Last day of a 'YYYY-MM' month */
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

export function AdvanceSheet({ month, q, onPay }: { month: string; q: (e: Employee) => boolean; onPay: (employeeId: string) => void }) {
  const db = useStore();
  const table = useRef<HTMLTableElement>(null);
  const [show, setShow] = useState<Show>('all');
  const byEmp = useMemo(() => new Map(db.employees.map((e) => [e.id, e])), [db.employees]);
  const staff = useMemo(() => db.employees.filter((e) => e.active).sort((a, b) => a.name.localeCompare(b.name)), [db.employees]);

  // the month's lines in date order; lines of the same day stay in the order they were typed
  const all = useMemo(
    () =>
      db.advances
        .map((a, k) => ({ a, k }))
        .filter(({ a }) => a.date.slice(0, 7) === month)
        .sort((x, y) => x.a.date.localeCompare(y.a.date) || x.k - y.k)
        .map(({ a }) => a),
    [db.advances, month],
  );
  const rows = all.filter((a) => {
    const e = byEmp.get(a.employeeId);
    if (e && !q(e)) return false;
    return show === 'all' || (show === 'done') === !!a.checked;
  });

  const total = (l: Advance[]) => l.reduce((s, a) => s + a.amount, 0);
  const done = all.filter((a) => a.checked);
  const people = useMemo(() => {
    const m = new Map<string, { n: number; sum: number }>();
    for (const a of all) {
      const p = m.get(a.employeeId) ?? { n: 0, sum: 0 };
      p.n += 1;
      p.sum += a.amount;
      m.set(a.employeeId, p);
    }
    return [...m.entries()].sort((x, y) => y[1].sum - x[1].sum);
  }, [all]);

  const defaultDate = () => {
    const t = today();
    if (t.slice(0, 7) === month) return t;
    return all.length ? all[all.length - 1].date : t < month ? `${month}-01` : monthEnd(month);
  };

  const warnPaid = (employeeId: string, date: string) => {
    if (db.payroll.some((p) => p.employeeId === employeeId && p.month === date.slice(0, 7) && p.paid))
      notify(`${byEmp.get(employeeId)?.name ?? 'This person'} is already marked paid for ${fmtMonth(date.slice(0, 7))} — check Month pay`, 'error');
  };
  const update = (a: Advance, patch: Partial<Advance>) => {
    const rec = { ...a, ...patch };
    db.save('advances', rec);
    if (patch.employeeId || patch.amount !== undefined || patch.date) warnPaid(rec.employeeId, rec.date);
    if (patch.date && patch.date.slice(0, 7) !== month) notify(`Moved to ${fmtMonth(patch.date.slice(0, 7))}`);
  };
  const del = async (a: Advance) => {
    if (await confirmAction(`Delete the advance of ${money(a.amount)} to ${byEmp.get(a.employeeId)?.name ?? '?'} (${fmtShort(a.date)})?`)) db.remove('advances', a.id);
  };
  const tickAll = (on: boolean) => {
    for (const a of rows) if (!!a.checked !== on) db.save('advances', { ...a, checked: on });
  };

  /* Enter / ↑ ↓ move up and down the column, like Excel */
  const nav: Nav = (ev, row, col) => {
    const to = ev.key === 'Enter' || ev.key === 'ArrowDown' ? row + 1 : ev.key === 'ArrowUp' ? row - 1 : null;
    if (to === null) return;
    if (to < 0) return;
    const target = table.current?.querySelector<HTMLElement>(`[data-nav="${to >= rows.length ? NEW : to}-${col}"]`);
    if (target) {
      ev.preventDefault();
      target.focus();
      if (target instanceof HTMLInputElement) target.select();
    }
  };

  const exportCSV = () =>
    downloadCSV(
      `advances-${month}.csv`,
      ['#', 'Name', 'ADV (Rs)', 'Date', 'Note', 'Checked'],
      rows.map((a, i) => [i + 1, byEmp.get(a.employeeId)?.name ?? '?', a.amount, a.date, a.note ?? '', a.checked ? 'Yes' : '']),
    );

  const allTicked = rows.length > 0 && rows.every((a) => a.checked);

  return (
    <>
      <div className="adv-sum">
        <div><span>Advances in {fmtMonth(month)}</span><strong>{money(total(all))}</strong><small>{num(all.length)} {all.length === 1 ? 'line' : 'lines'} · {num(people.length)} {people.length === 1 ? 'person' : 'people'}</small></div>
        <div><span>Checked</span><strong className="text-green">{money(total(done))}</strong><small>{num(done.length)} ticked</small></div>
        <div><span>Not checked</span><strong>{money(total(all) - total(done))}</strong><small>{num(all.length - done.length)} to check</small></div>
      </div>

      <div className="toolbar" style={{ marginBottom: 8 }}>
        <Chips
          options={[
            { id: 'all' as Show, label: 'All lines', count: all.length },
            { id: 'open' as Show, label: 'Not checked', count: all.length - done.length },
            { id: 'done' as Show, label: 'Checked', count: done.length },
          ]}
          value={show}
          onChange={setShow}
        />
        <span className="spacer" />
        <button className="btn btn-ghost" onClick={exportCSV}><Download size={16} /> Excel</button>
      </div>

      <div className="sheet-wrap">
        <table ref={table} className="sheet no-rn entry-grid advsheet">
          <thead>
            <tr>
              <th className="adv-n">#</th>
              <th>Name</th>
              <th className="num">ADV (Rs)</th>
              <th>Date</th>
              <th>Note</th>
              <th className="adv-ck">
                <label className="adv-tick" title={allTicked ? 'Untick all shown' : 'Tick all shown'}>
                  <input type="checkbox" checked={allTicked} disabled={!rows.length} onChange={(e) => tickAll(e.target.checked)} />
                  <span><Check size={14} /></span>
                </label>
              </th>
              <th className="adv-x" aria-label="Delete" />
            </tr>
          </thead>
          <tbody>
            {rows.map((a, i) => (
              <AdvRow key={a.id} a={a} n={i + 1} row={i} staff={staff} byEmp={byEmp} nav={nav} onChange={(p) => update(a, p)} onDelete={() => del(a)} onPay={onPay} />
            ))}
            <NewRow key={month} month={month} n={rows.length + 1} staff={staff} defaultDate={defaultDate} nav={nav} lastRow={rows.length - 1} onAdd={(rec) => { db.save('advances', rec); warnPaid(rec.employeeId, rec.date); if (rec.date.slice(0, 7) !== month) notify(`Saved in ${fmtMonth(rec.date.slice(0, 7))}`); }} />
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td className="adv-n" />
                <td className="tot-word">Total</td>
                <td className="num"><b>{num(total(rows))}</b></td>
                <td colSpan={4} className="muted small">{show === 'all' ? '' : show === 'open' ? 'not checked' : 'checked'}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="pf-note">
        Pick a name, type the ADV and press <b>Enter</b> — the line is saved and a new one starts. The same person can have many lines. Every line is taken off that person’s pay in <b>Month pay</b> (a minus carries into next month) and goes into the yearly Excel. Tick ✓ when a line is checked.
      </p>

      {people.length > 0 && (
        <>
          <h3 className="section-title">By person — {fmtMonth(month)}</h3>
          <div className="adv-people">
            {people.map(([id, p]) => (
              <button key={id} type="button" className="adv-person" onClick={() => onPay(id)} title="Open this person’s month pay">
                <span className="nm">{byEmp.get(id)?.name ?? '?'}</span>
                <span className="muted small">{p.n} {p.n === 1 ? 'line' : 'lines'}</span>
                <b>{money(p.sum)}</b>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/* ---------- one saved line, edited in place ---------- */
function AdvRow({ a, n, row, staff, byEmp, nav, onChange, onDelete, onPay }: {
  a: Advance; n: number; row: number; staff: Employee[]; byEmp: Map<string, Employee>; nav: Nav;
  onChange: (p: Partial<Advance>) => void; onDelete: () => void; onPay: (id: string) => void;
}) {
  const [amt, setAmt] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const commitAmt = () => {
    if (amt === null) return;
    const v = Number(amt);
    if (amt.trim() === '' || !(v > 0)) notify('An advance needs an amount — use the bin to delete the line', 'error');
    else if (v !== a.amount) onChange({ amount: v });
    setAmt(null);
  };
  const commitNote = () => {
    if (note === null) return;
    if ((note.trim() || undefined) !== a.note) onChange({ note: note.trim() || undefined });
    setNote(null);
  };
  const emp = byEmp.get(a.employeeId);
  return (
    <tr className={a.checked ? 'adv-done' : ''}>
      <td className="adv-n" data-label="#">{n}</td>
      <td className="cell-primary" data-label="Name">
        <StaffPicker
          value={a.employeeId}
          staff={emp && !emp.active ? [...staff, emp] : staff}
          nav={`${row}-0`}
          onPick={(id) => id !== a.employeeId && onChange({ employeeId: id })}
          onKey={(ev) => nav(ev, row, 0)}
          onOpen={() => onPay(a.employeeId)}
        />
      </td>
      <td className="num" data-label="ADV (Rs)">
        <input
          className="input num-in adv-amt"
          inputMode="decimal"
          data-nav={`${row}-1`}
          value={amt ?? String(a.amount)}
          onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))}
          onFocus={(e) => e.target.select()}
          onBlur={commitAmt}
          onKeyDown={(e) => { if (e.key === 'Escape') { setAmt(null); (e.target as HTMLInputElement).blur(); } nav(e, row, 1); }}
        />
      </td>
      <td data-label="Date">
        <input className="input adv-date" type="date" data-nav={`${row}-2`} value={a.date} onChange={(e) => e.target.value && onChange({ date: e.target.value })} onKeyDown={(e) => nav(e, row, 2)} />
      </td>
      <td data-label="Note">
        <input
          className="input"
          data-nav={`${row}-3`}
          value={note ?? a.note ?? ''}
          placeholder="—"
          onChange={(e) => setNote(e.target.value)}
          onBlur={commitNote}
          onKeyDown={(e) => nav(e, row, 3)}
        />
      </td>
      <td className="adv-ck" data-label="Checked">
        <label className="adv-tick" title={a.checked ? 'Checked — click to untick' : 'Tick when checked'}>
          <input type="checkbox" checked={!!a.checked} onChange={(e) => onChange({ checked: e.target.checked })} />
          <span><Check size={14} /></span>
        </label>
      </td>
      <td className="adv-x">
        <button type="button" className="icon-btn" onClick={onDelete} aria-label="Delete this line" title="Delete this line"><Trash2 size={15} /></button>
      </td>
    </tr>
  );
}

/* ---------- the blank line at the bottom: type a new advance here ---------- */
function NewRow({ month, n, staff, defaultDate, nav, lastRow, onAdd }: {
  month: string; n: number; staff: Employee[]; defaultDate: () => string; nav: Nav; lastRow: number; onAdd: (a: Advance) => void;
}) {
  const [f, setF] = useState(() => ({ employeeId: '', amount: '', date: defaultDate(), note: '' }));
  const nameRef = useRef<HTMLTableRowElement>(null);
  // move the cursor straight away, so fast typing never lands in the wrong box
  const focusCol = (col: number) => {
    const el = nameRef.current?.querySelector<HTMLInputElement>(`[data-nav="new-${col}"]`);
    el?.focus();
    el?.select();
  };
  const focusName = () => focusCol(0);
  const add = () => {
    const amount = Number(f.amount);
    if (!f.employeeId) {
      notify('Pick the name from the Staff list', 'error');
      focusName();
      return;
    }
    if (!(amount > 0)) return notify('Type the advance amount', 'error');
    if (!f.date) return notify('Enter the date', 'error');
    onAdd({ id: uid(), employeeId: f.employeeId, date: f.date, amount, method: 'Cash', note: f.note.trim() || undefined });
    setF({ employeeId: '', amount: '', date: f.date, note: '' });
    focusName();
  };
  // ↑ from the blank line goes back into the sheet; Enter saves the line
  const key = (col: number) => (ev: React.KeyboardEvent<HTMLElement>) => {
    if (ev.key === 'Enter' && col > 0) {
      ev.preventDefault();
      add();
    } else if (ev.key === 'ArrowUp' && lastRow >= 0) nav(ev, lastRow + 1, col);
  };
  const ready = !!f.employeeId && Number(f.amount) > 0;
  return (
    <tr className="adv-new" ref={nameRef}>
      <td className="adv-n" data-label="#">{n}</td>
      <td className="cell-primary" data-label="Name">
        <StaffPicker
          value={f.employeeId}
          staff={staff}
          nav="new-0"
          placeholder="Type a name…"
          autoFocus={n === 1}
          onPick={(id) => {
            setF((x) => ({ ...x, employeeId: id }));
            focusCol(1);
          }}
          onKey={key(0)}
        />
      </td>
      <td className="num" data-label="ADV (Rs)">
        <input className="input num-in adv-amt" inputMode="decimal" data-nav="new-1" placeholder="ADV" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') })} onKeyDown={key(1)} />
      </td>
      <td data-label="Date">
        <input className="input adv-date" type="date" data-nav="new-2" value={f.date} min={`${month}-01`} onChange={(e) => setF({ ...f, date: e.target.value })} onKeyDown={key(2)} />
      </td>
      <td data-label="Note">
        <input className="input" data-nav="new-3" placeholder="optional" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onKeyDown={key(3)} />
      </td>
      <td className="adv-ck" colSpan={2}>
        <button type="button" className={`btn ${ready ? 'btn-primary' : ''} adv-add`} onClick={add}>Add ↵</button>
      </td>
    </tr>
  );
}

/* ---------- name picker: only people from the Staff list ---------- */
/** Names starting with the text first, then a word starting with it, then containing it */
function findStaff(staff: Employee[], text: string) {
  const t = text.trim().toLowerCase();
  if (!t) return staff;
  const starts = staff.filter((e) => e.name.toLowerCase().startsWith(t));
  const words = staff.filter((e) => !starts.includes(e) && e.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(t)));
  const inside = staff.filter((e) => !starts.includes(e) && !words.includes(e) && e.name.toLowerCase().includes(t));
  return [...starts, ...words, ...inside];
}

function StaffPicker({ value, staff, nav, placeholder, autoFocus, onPick, onKey, onOpen }: {
  value: string; staff: Employee[]; nav: string; placeholder?: string; autoFocus?: boolean;
  onPick: (id: string) => void; onKey: (ev: React.KeyboardEvent<HTMLElement>) => void; onOpen?: () => void;
}) {
  const current = staff.find((e) => e.id === value);
  const [text, setText] = useState<string | null>(null); // null = not typing, show the saved name
  const [hi, setHi] = useState(0);
  const typing = text !== null;
  // the list floats over the page (the sheet scrolls sideways and would cut it off)
  const box = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  useEffect(() => {
    if (!typing) return;
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (r) setPos({ left: r.left, top: r.bottom + 2, width: Math.max(r.width, 200) });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [typing]);
  const matches = useMemo(() => findStaff(staff, text ?? ''), [text, staff]);

  const live = useRef<string | null>(null); // what is typed right now (the blur timer reads it)
  live.current = text;
  const pick = (e: Employee) => {
    live.current = null;
    setText(null);
    onPick(e.id);
  };
  const finish = () => {
    if (live.current === null) return;
    const t = live.current.trim().toLowerCase();
    const exact = staff.find((e) => e.name.toLowerCase() === t);
    const found = findStaff(staff, t);
    if (exact) pick(exact);
    else if (t && found.length === 1) pick(found[0]);
    else {
      if (t) notify('Not in the Staff list — pick a name from the list (add new people in Staff list)', 'error');
      setText(null);
    }
  };
  return (
    <div className="adv-pick">
      <input
        ref={box}
        className={`input adv-name ${current ? '' : 'empty'}`}
        data-nav={nav}
        value={text ?? current?.name ?? ''}
        placeholder={placeholder ?? 'Name'}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={typing}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          setHi(0);
        }}
        onBlur={() => setTimeout(finish, 120)}
        onKeyDown={(e) => {
          if (typing && matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
            return;
          }
          if (typing && (e.key === 'Enter' || e.key === 'Tab')) {
            if (matches[hi]) {
              if (e.key === 'Enter') e.preventDefault();
              pick(matches[hi]);
            }
            return;
          }
          if (e.key === 'Escape') {
            setText(null);
            return;
          }
          onKey(e);
        }}
        onDoubleClick={onOpen}
      />
      {typing && pos && (
        <div className="adv-menu" role="listbox" style={{ left: pos.left, top: pos.top, width: pos.width }}>
          {matches.slice(0, 8).map((e, i) => (
            <button key={e.id} type="button" role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseDown={(ev) => { ev.preventDefault(); pick(e); }}>
              {e.name}
              {e.role && <span className="muted small"> · {e.role}</span>}
            </button>
          ))}
          {!matches.length && <div className="muted small adv-none">No one by that name in the Staff list</div>}
        </div>
      )}
    </div>
  );
}
