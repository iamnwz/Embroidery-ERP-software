// Advances register of one month, laid out like the factory's Excel sheet:
//   #  ·  NAME  ·  ADV  ·  date  ·  note  ·  ✓
// Every line with an amount is a row of staff_advances, so Month pay (deduction and carry-forward)
// and the yearly Excel pick it up with no extra step.
//
// Keyboard, like Excel: Enter always goes DOWN one row in the same column, never sideways.
// NAME is a dropdown of the Staff list: click it (or type a letter / Space) to open, ↑ ↓ to move,
// Enter picks and closes. Enter on a closed NAME never reopens it; it moves to the next row's NAME.
//
// Names can be typed first and amounts later: a line with a name but no ADV yet is a draft kept on
// this device (Rs 0 in Month pay). The moment its ADV is typed it is saved like any other line.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Download, Trash2 } from 'lucide-react';
import { Chips, confirmAction } from './ui';
import { notify } from './ui/toast';
import { useStore } from '../store/store';
import { fmtMonth, fmtShort, money, num, today, uid } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { Advance, Employee } from '../types';

type Show = 'all' | 'open' | 'done';
/** A line with a name but no amount yet (kept on this device until the ADV is typed) */
export type AdvDraft = { id: string; employeeId: string; date: string; note?: string; checked?: boolean };
type Line = { a: Advance; draft: boolean };
type Move = (row: number, col: number) => boolean;

const DRAFTS_KEY = 'emb-advance-drafts';
const ORDER_KEY = 'emb-advance-order';

/** Last day of a 'YYYY-MM' month */
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

/** A value kept in this browser (survives a reload); never sent anywhere */
function useLocal<T>(key: string, init: T): [T, (f: (v: T) => T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : init;
    } catch {
      return init;
    }
  });
  const set = (f: (v: T) => T) =>
    setV((old) => {
      const next = f(old);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage full or blocked: keep it for this visit */
      }
      return next;
    });
  return [v, set];
}

/**
 * The sheet's line order: the order the lines were typed (as remembered on this device), then any
 * line not in that list (saved elsewhere, or before) in the order it was saved.
 */
export function orderLines<T extends { id: string }>(saved: T[], drafts: T[], order: string[] = []): T[] {
  const byId = new Map([...saved, ...drafts].map((x) => [x.id, x]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const x = byId.get(id);
    if (x && !seen.has(id)) {
      out.push(x);
      seen.add(id);
    }
  }
  for (const x of [...saved, ...drafts]) if (!seen.has(x.id)) {
    out.push(x);
    seen.add(x.id);
  }
  return out;
}

export function AdvanceSheet({ month, q, onPay }: { month: string; q: (e: Employee) => boolean; onPay: (employeeId: string) => void }) {
  const db = useStore();
  const table = useRef<HTMLTableElement>(null);
  const [show, setShow] = useState<Show>('all');
  const [drafts, setDrafts] = useLocal<AdvDraft[]>(DRAFTS_KEY, []);
  const [orders, setOrders] = useLocal<Record<string, string[]>>(ORDER_KEY, {});
  const byEmp = useMemo(() => new Map(db.employees.map((e) => [e.id, e])), [db.employees]);
  const staff = useMemo(() => db.employees.filter((e) => e.active).sort((a, b) => a.name.localeCompare(b.name)), [db.employees]);

  const saved = useMemo(() => db.advances.filter((a) => a.date.slice(0, 7) === month), [db.advances, month]);
  const savedIds = useMemo(() => new Set(db.advances.map((a) => a.id)), [db.advances]);
  // a draft whose line got saved (here or on another device) is no longer a draft
  const monthDrafts = drafts.filter((d) => d.date.slice(0, 7) === month && !savedIds.has(d.id));
  const all: Line[] = orderLines(
    saved.map((a) => ({ id: a.id, line: { a, draft: false } })),
    monthDrafts.map((d) => ({ id: d.id, line: { a: { ...d, amount: 0, method: 'Cash' }, draft: true } })),
    orders[month],
  ).map((x) => x.line);
  const rows = all.filter(({ a }) => {
    const e = byEmp.get(a.employeeId);
    if (e && !q(e)) return false;
    return show === 'all' || (show === 'done') === !!a.checked;
  });

  const total = (l: Line[]) => l.reduce((s, { a }) => s + a.amount, 0);
  const done = all.filter((l) => l.a.checked);
  const waiting = all.filter((l) => l.draft).length;
  const people = useMemo(() => {
    const m = new Map<string, { n: number; sum: number }>();
    for (const a of saved) {
      const p = m.get(a.employeeId) ?? { n: 0, sum: 0 };
      p.n += 1;
      p.sum += a.amount;
      m.set(a.employeeId, p);
    }
    return [...m.entries()].sort((x, y) => y[1].sum - x[1].sum);
  }, [saved]);

  const defaultDate = () => {
    const t = today();
    if (t.slice(0, 7) === month) return t;
    return all.length ? all[all.length - 1].a.date : t < month ? `${month}-01` : monthEnd(month);
  };

  /* ---- focus moves: every box has data-r (row, or the blank row) and data-c (column) ---- */
  const cell = (row: number, col: number) =>
    table.current?.querySelector<HTMLElement>(`[data-r="${row >= rows.length ? 'new' : row}"][data-c="${col}"]`) ?? null;
  const focusEl = (el: HTMLElement | null) => {
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLInputElement && el.type !== 'date') el.select();
    return true;
  };
  const move: Move = (row, col) => row >= 0 && row <= rows.length && focusEl(cell(row, col));
  // after a new line appears, put the cursor on it (it takes the blank row's place)
  const pending = useRef<{ id: string; col: number } | null>(null);
  useEffect(() => {
    if (!pending.current) return;
    const { id, col } = pending.current;
    pending.current = null;
    focusEl(table.current?.querySelector<HTMLElement>(`tr[data-id="${id}"] [data-c="${col}"]`) ?? null);
  });

  /* ---- changes ---- */
  const warnPaid = (employeeId: string, date: string) => {
    if (db.payroll.some((p) => p.employeeId === employeeId && p.month === date.slice(0, 7) && p.paid))
      notify(`${byEmp.get(employeeId)?.name ?? 'This person'} is already marked paid for ${fmtMonth(date.slice(0, 7))} — check Month pay`, 'error');
  };
  const dropDraft = (id: string) => setDrafts((l) => l.filter((d) => d.id !== id));
  const update = ({ a, draft }: Line, patch: Partial<Advance>) => {
    const rec = { ...a, ...patch };
    if (patch.date && patch.date.slice(0, 7) !== month) notify(`Moved to ${fmtMonth(patch.date.slice(0, 7))}`);
    if (draft) {
      if (rec.amount > 0) {
        // the ADV is in: save the line for real (same id, so it keeps its place)
        db.save('advances', { id: rec.id, employeeId: rec.employeeId, date: rec.date, amount: rec.amount, method: 'Cash', note: rec.note, checked: rec.checked });
        dropDraft(rec.id);
        warnPaid(rec.employeeId, rec.date);
      } else {
        setDrafts((l) => l.map((d) => (d.id === rec.id ? { id: d.id, employeeId: rec.employeeId, date: rec.date, note: rec.note, checked: rec.checked } : d)));
      }
      return;
    }
    db.save('advances', rec);
    if (patch.employeeId || patch.amount !== undefined || patch.date) warnPaid(rec.employeeId, rec.date);
  };
  const del = async ({ a, draft }: Line) => {
    if (draft) return dropDraft(a.id);
    if (await confirmAction(`Delete the advance of ${money(a.amount)} to ${byEmp.get(a.employeeId)?.name ?? '?'} (${fmtShort(a.date)})?`)) db.remove('advances', a.id);
  };
  const tickAll = (on: boolean) => {
    for (const l of rows) if (!!l.a.checked !== on) update(l, { checked: on });
  };
  /** The blank row got a name: a new line (saved if it has an ADV, else a draft) */
  const addLine = (f: { employeeId: string; amount: number; date: string; note?: string }) => {
    const id = uid();
    setOrders((o) => ({ ...o, [month]: [...all.map((l) => l.a.id), id] }));
    if (f.amount > 0) {
      db.save('advances', { id, employeeId: f.employeeId, date: f.date, amount: f.amount, method: 'Cash', note: f.note });
      warnPaid(f.employeeId, f.date);
    } else setDrafts((l) => [...l, { id, employeeId: f.employeeId, date: f.date, note: f.note }]);
    if (f.date.slice(0, 7) !== month) notify(`Saved in ${fmtMonth(f.date.slice(0, 7))}`);
    if (show === 'done') setShow('all');
    pending.current = { id, col: 0 };
  };

  const exportCSV = () =>
    downloadCSV(
      `advances-${month}.csv`,
      ['#', 'Name', 'ADV (Rs)', 'Date', 'Note', 'Checked'],
      rows.map(({ a, draft }, i) => [i + 1, byEmp.get(a.employeeId)?.name ?? '?', draft ? '' : a.amount, a.date, a.note ?? '', a.checked ? 'Yes' : '']),
    );

  const allTicked = rows.length > 0 && rows.every((l) => l.a.checked);

  return (
    <>
      <div className="adv-sum">
        <div><span>Advances in {fmtMonth(month)}</span><strong>{money(total(all))}</strong><small>{num(saved.length)} {saved.length === 1 ? 'line' : 'lines'} · {num(people.length)} {people.length === 1 ? 'person' : 'people'}</small></div>
        <div><span>Checked</span><strong className="text-green">{money(total(done))}</strong><small>{num(done.length)} ticked</small></div>
        <div><span>Not checked</span><strong>{money(total(all) - total(done))}</strong><small>{waiting ? <span className="adv-wait">{num(waiting)} {waiting === 1 ? 'name' : 'names'} waiting for ADV</span> : `${num(all.length - done.length)} to check`}</small></div>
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
            {rows.map((l, i) => (
              <AdvRow key={l.a.id} line={l} n={i + 1} row={i} staff={staff} byEmp={byEmp} move={move} onChange={(p) => update(l, p)} onDelete={() => del(l)} />
            ))}
            <NewRow key={month} month={month} n={rows.length + 1} row={rows.length} staff={staff} defaultDate={defaultDate} move={move} onAdd={addLine} />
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
        Click a <b>Name</b> to open the Staff list, use ↑ ↓ and press <b>Enter</b> to pick. <b>Enter</b> always goes down to the next row in the same column — type all the names first and the ADV amounts later if you like.
        A name without ADV is kept on this device and counts as Rs 0; it is saved as soon as its ADV is typed. Every line is taken off that person’s pay in <b>Month pay</b> (a minus carries into next month) and goes into the yearly Excel. Tick ✓ when a line is checked.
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

/** Enter / ↓ go down, ↑ goes up, in the same column (the date box keeps ↑ ↓ for the date itself) */
const vertical = (ev: React.KeyboardEvent<HTMLElement>, row: number, col: number, move: Move, arrows = true) => {
  const to = ev.key === 'Enter' || (arrows && ev.key === 'ArrowDown') ? row + 1 : arrows && ev.key === 'ArrowUp' ? row - 1 : null;
  if (to === null) return;
  ev.preventDefault();
  move(to, col);
};

/* ---------- one line, edited in place ---------- */
function AdvRow({ line, n, row, staff, byEmp, move, onChange, onDelete }: {
  line: Line; n: number; row: number; staff: Employee[]; byEmp: Map<string, Employee>; move: Move;
  onChange: (p: Partial<Advance>) => void; onDelete: () => void;
}) {
  const { a, draft } = line;
  const [amt, setAmt] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const commitAmt = () => {
    if (amt === null) return;
    const v = Number(amt);
    setAmt(null);
    if (amt.trim() === '' || !(v > 0)) {
      if (!draft) notify('A saved line needs an amount — use the bin to delete the line', 'error');
      return;
    }
    if (v !== a.amount) onChange({ amount: v });
  };
  const commitNote = () => {
    if (note === null) return;
    if ((note.trim() || undefined) !== a.note) onChange({ note: note.trim() || undefined });
    setNote(null);
  };
  const emp = byEmp.get(a.employeeId);
  return (
    <tr data-id={a.id} className={`${a.checked ? 'adv-done' : ''} ${draft ? 'adv-draft' : ''}`} title={draft ? 'Waiting for the ADV amount — kept on this device until it is typed' : undefined}>
      <td className="adv-n" data-label="#">{n}</td>
      <td className="cell-primary" data-label="Name">
        <NameSelect
          value={a.employeeId}
          staff={emp && !emp.active ? [...staff, emp] : staff}
          row={row}
          onPick={(id) => id !== a.employeeId && onChange({ employeeId: id })}
          move={move}
        />
      </td>
      <td className="num" data-label="ADV (Rs)">
        <input
          className="input num-in adv-amt"
          inputMode="decimal"
          data-r={row}
          data-c={1}
          placeholder={draft ? 'ADV' : ''}
          value={amt ?? (a.amount ? String(a.amount) : '')}
          onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))}
          onFocus={(e) => e.target.select()}
          onBlur={commitAmt}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setAmt(null);
              return;
            }
            vertical(e, row, 1, move);
          }}
        />
      </td>
      <td data-label="Date">
        <input className="input adv-date" type="date" data-r={row} data-c={2} value={a.date} onChange={(e) => e.target.value && onChange({ date: e.target.value })} onKeyDown={(e) => vertical(e, row, 2, move, false)} />
      </td>
      <td data-label="Note">
        <input
          className="input"
          data-r={row}
          data-c={3}
          value={note ?? a.note ?? ''}
          placeholder="—"
          onChange={(e) => setNote(e.target.value)}
          onBlur={commitNote}
          onKeyDown={(e) => vertical(e, row, 3, move)}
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

/* ---------- the blank line at the bottom: picking a name here starts a new line ---------- */
function NewRow({ month, n, row, staff, defaultDate, move, onAdd }: {
  month: string; n: number; row: number; staff: Employee[]; defaultDate: () => string; move: Move;
  onAdd: (f: { employeeId: string; amount: number; date: string; note?: string }) => void;
}) {
  const [f, setF] = useState(() => ({ amount: '', date: defaultDate(), note: '' }));
  const pick = (employeeId: string) => {
    const date = f.date || defaultDate();
    onAdd({ employeeId, amount: Number(f.amount) || 0, date, note: f.note.trim() || undefined });
    setF({ amount: '', date, note: '' });
  };
  // Enter on the blank row has nowhere further down to go; it only reminds about the name
  const key = (col: number, arrows = true) => (ev: React.KeyboardEvent<HTMLElement>) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if ((col === 1 && f.amount) || (col === 3 && f.note.trim())) notify('Now pick the name for this line', 'error');
      return;
    }
    if (arrows && ev.key === 'ArrowUp') {
      ev.preventDefault();
      move(row - 1, col);
    }
  };
  return (
    <tr className="adv-new">
      <td className="adv-n" data-label="#">{n}</td>
      <td className="cell-primary" data-label="Name">
        <NameSelect value="" staff={staff} row={row} placeholder="Pick a name…" onPick={pick} move={move} />
      </td>
      <td className="num" data-label="ADV (Rs)">
        <input className="input num-in adv-amt" inputMode="decimal" data-r="new" data-c={1} placeholder="ADV" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') })} onKeyDown={key(1)} />
      </td>
      <td data-label="Date">
        <input className="input adv-date" type="date" data-r="new" data-c={2} value={f.date} min={`${month}-01`} onChange={(e) => setF({ ...f, date: e.target.value })} onKeyDown={key(2, false)} />
      </td>
      <td data-label="Note">
        <input className="input" data-r="new" data-c={3} placeholder="optional" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onKeyDown={key(3)} />
      </td>
      <td className="adv-ck" colSpan={2} />
    </tr>
  );
}

/* ---------- NAME dropdown: only people from the Staff list ---------- */
/** Names starting with the text first, then a word starting with it, then containing it */
function findStaff(staff: Employee[], text: string) {
  const t = text.trim().toLowerCase();
  if (!t) return staff;
  const starts = staff.filter((e) => e.name.toLowerCase().startsWith(t));
  const words = staff.filter((e) => !starts.includes(e) && e.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(t)));
  const inside = staff.filter((e) => !starts.includes(e) && !words.includes(e) && e.name.toLowerCase().includes(t));
  return [...starts, ...words, ...inside];
}

/**
 * A dropdown that looks like the Production operator box but is driven by our own keys, so Enter
 * never reopens it (a native <select> on Windows does). Closed: Enter / ↓ go down a row, ↑ goes up;
 * click, Space, Alt+↓ or typing a letter opens it. Open: ↑ ↓ move, Enter picks and closes, Esc closes.
 */
function NameSelect({ value, staff, row, placeholder, onPick, move }: {
  value: string; staff: Employee[]; row: number; placeholder?: string; onPick: (id: string) => void; move: Move;
}) {
  const current = staff.find((e) => e.id === value);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const options = useMemo(() => findStaff(staff, query), [staff, query]);
  const isNew = placeholder !== undefined;

  // the list floats over the page (the sheet scrolls sideways and would cut it off)
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (r) setPos({ left: r.left, top: r.bottom + 2, width: Math.max(r.width, 210) });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);
  useEffect(() => {
    if (open) menu.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [open, hi, pos]);

  const openList = (q = '') => {
    setQuery(q);
    const list = findStaff(staff, q);
    setHi(q ? 0 : Math.max(0, list.findIndex((e) => e.id === value)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const choose = (e: Employee | undefined) => {
    close();
    if (e) onPick(e.id);
  };

  const onKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const letter = ev.key.length === 1 && ev.key !== ' ' && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    if (open) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (options.length) setHi((h) => Math.min(options.length - 1, Math.max(0, h + (ev.key === 'ArrowDown' ? 1 : -1))));
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        choose(options[hi]);
      } else if (ev.key === 'Escape' || ev.key === 'Tab') {
        if (ev.key === 'Escape') ev.preventDefault();
        close();
      } else if (ev.key === 'Backspace') {
        ev.preventDefault();
        setQuery((s) => s.slice(0, -1));
        setHi(0);
      } else if (letter || (ev.key === ' ' && query)) {
        ev.preventDefault();
        setQuery((s) => s + ev.key);
        setHi(0);
      }
      return;
    }
    if (ev.key === 'Enter' || (ev.key === 'ArrowDown' && !ev.altKey)) {
      ev.preventDefault();
      if (!isNew) move(row + 1, 0);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      move(row - 1, 0);
    } else if (ev.key === ' ' || ev.key === 'F2' || (ev.key === 'ArrowDown' && ev.altKey)) {
      ev.preventDefault();
      openList();
    } else if (letter) {
      ev.preventDefault();
      openList(ev.key);
    }
  };

  return (
    <div className="adv-pick">
      <div
        ref={box}
        tabIndex={0}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={current ? `Name: ${current.name}` : 'Name'}
        className={`input adv-sel ${current ? '' : 'empty'} ${open ? 'open' : ''}`}
        data-r={isNew ? 'new' : row}
        data-c={0}
        onMouseDown={(ev) => {
          if (ev.button !== 0) return;
          ev.preventDefault(); // keep the focus here; open / close on the click
          box.current?.focus();
          if (open) close();
          else openList();
        }}
        onKeyDown={onKeyDown}
        onBlur={close}
      >
        <span>{current?.name ?? placeholder ?? '—'}</span>
        <ChevronDown size={15} />
      </div>
      {open && pos && (
        <div ref={menu} className="adv-menu" role="listbox" style={{ left: pos.left, top: pos.top, width: pos.width }}>
          {query && <div className="adv-q">Search: <b>{query}</b></div>}
          {options.map((e, i) => (
            <button
              key={e.id}
              type="button"
              tabIndex={-1}
              role="option"
              aria-selected={i === hi}
              className={`${i === hi ? 'on' : ''} ${e.id === value ? 'cur' : ''}`}
              onMouseDown={(ev) => {
                ev.preventDefault();
                choose(e);
              }}
              onMouseEnter={() => setHi(i)}
            >
              {e.name}
              {e.role && <span className="muted small"> · {e.role}</span>}
            </button>
          ))}
          {!options.length && <div className="muted small adv-none">No one by that name in the Staff list</div>}
        </div>
      )}
    </div>
  );
}
