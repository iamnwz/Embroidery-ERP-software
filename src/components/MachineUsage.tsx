import { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Chips, Modal, SearchBox, Sheet, type Col } from './ui';
import { MoveForm } from './forms';
import { useStore } from '../store/store';
import { byId, itemSearchText, itemTitle, outCosts, round2, sumCost, type OutCost } from '../store/selectors';
import { fmtDate, fmtMonth, matches, money, num } from '../lib/format';
import type { Item, Move } from '../types';

type View = 'day' | 'item';
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayName = (iso: string) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];

/** One machine's (or all machines') material and parts for a month, from Stock OUT, with cost = qty × rate.
 *  By day: one row per date (click for that day's list). By item: totals per item and machine. */
export function MachineUsage({ month, machine, onMachine, onBack }: { month: string; machine: string; onMachine: (id: string) => void; onBack: () => void }) {
  const db = useStore();
  const [view, setView] = useState<View>('day');
  const [cat, setCat] = useState('ALL');
  const [q, setQ] = useState('');
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [edit, setEdit] = useState<Move | null>(null);
  const items = useMemo(() => byId(db.items), [db.items]);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const machinesById = useMemo(() => byId(db.machines), [db.machines]);
  const monthCosts = useMemo(() => outCosts(db, month), [db, month]);

  const machines = db.machines.filter((m) => m.active || monthCosts.some((c) => c.move.machineId === m.id));
  const shown = monthCosts.filter((c) => {
    const it = items.get(c.move.itemId);
    return !!it && (!machine || c.move.machineId === machine) && (cat === 'ALL' || it.categoryId === cat) && matches(q, itemSearchText(it, cats));
  });
  const mName = (id?: string) => machinesById.get(id ?? '')?.name ?? 'No machine';
  const heading = machine ? `Machine ${mName(machine)}` : 'All machines';

  const title = (it: Item) => `${it.group ? `${it.group} · ` : ''}${itemTitle(it, cats.get(it.categoryId))}`;
  const catSort = (it: Item) => cats.get(it.categoryId)?.sort ?? 99;
  const sortCosts = (list: OutCost[]) =>
    [...list].sort((a, b) => {
      const ia = items.get(a.move.itemId)!, ib = items.get(b.move.itemId)!;
      return mName(a.move.machineId).localeCompare(mName(b.move.machineId)) || catSort(ia) - catSort(ib) || title(ia).localeCompare(title(ib), undefined, { numeric: true });
    });

  /* ---------- by day ---------- */
  type DayRow = { id: string; list: OutCost[] };
  const dayMap = new Map<string, DayRow>();
  for (const c of shown) {
    const d = dayMap.get(c.move.date) ?? { id: c.move.date, list: [] };
    d.list.push(c);
    dayMap.set(c.move.date, d);
  }
  const days = [...dayMap.values()].sort((a, b) => b.id.localeCompare(a.id));
  const summarize = (list: OutCost[]) => {
    const per = new Map<string, { qty: number; amount: number }>();
    for (const c of list) {
      const x = per.get(c.move.itemId) ?? { qty: 0, amount: 0 };
      per.set(c.move.itemId, { qty: round2(x.qty + c.move.qty), amount: round2(x.amount + c.amount) });
    }
    return [...per].map(([id, v]) => ({ it: items.get(id)!, ...v }));
  };
  const machineNames = (list: OutCost[]) => [...new Set(list.map((c) => c.move.machineId))].map(mName).sort().join(', ');

  const dayCols: Col<DayRow>[] = [
    { label: 'Date', cell: (d) => <span className="strong nowrap">{fmtDate(d.id)} <span className="muted small">{dayName(d.id)}</span></span> },
    ...(machine ? [] : [{ label: 'Machines', cell: (d: DayRow) => <span className="nowrap">{machineNames(d.list)}</span> }]),
    {
      label: 'Material issued',
      cell: (d) => {
        const list = summarize(d.list);
        return (
          <span className="day-items">
            {list.slice(0, 4).map(({ it, qty, amount }) => (
              <span key={it.id}>
                <span className="muted">{cats.get(it.categoryId)?.name}</span> {title(it)} — <b>{num(qty, 2)}</b>
                {it.unit ? ` ${it.unit}` : ''}
                {amount > 0 && <span className="muted"> · {money(amount)}</span>}
              </span>
            ))}
            {list.length > 4 && <span className="muted">+{list.length - 4} more</span>}
          </span>
        );
      },
    },
    { label: 'Cost (Rs)', num: true, cell: (d) => <span className="strong">{num(sumCost(d.list))}</span>, total: (l) => num(l.reduce((s, d) => s + sumCost(d.list), 0)) },
  ];

  /* ---------- by item ---------- */
  type ItemRow = { id: string; per: Map<string, { qty: number; amount: number }>; qty: number; amount: number };
  const byItem = new Map<string, ItemRow>();
  for (const c of shown) {
    const m = c.move;
    const r = byItem.get(m.itemId) ?? { id: m.itemId, per: new Map(), qty: 0, amount: 0 };
    const key = m.machineId ?? '';
    const x = r.per.get(key) ?? { qty: 0, amount: 0 };
    r.per.set(key, { qty: round2(x.qty + m.qty), amount: round2(x.amount + c.amount) });
    r.qty = round2(r.qty + m.qty);
    r.amount = round2(r.amount + c.amount);
    byItem.set(m.itemId, r);
  }
  const itemRows = [...byItem.values()].sort((a, b) => {
    const ia = items.get(a.id)!, ib = items.get(b.id)!;
    return catSort(ia) - catSort(ib) || title(ia).localeCompare(title(ib), undefined, { numeric: true });
  });
  const shownMachines = machine ? [] : machines;
  const itemCols: Col<ItemRow>[] = [
    { label: 'Category', cell: (r) => <span className="muted">{cats.get(items.get(r.id)!.categoryId)?.name}</span> },
    { label: 'Item', cell: (r) => <span className="strong">{title(items.get(r.id)!)}</span> },
    { label: 'Unit', cell: (r) => <span className="muted">{items.get(r.id)!.unit}</span> },
    ...shownMachines.map((m) => ({
      label: m.name,
      num: true,
      cell: (r: ItemRow) => {
        const x = r.per.get(m.id);
        return x ? <span className="slot-cell"><b>{num(x.qty, 2)}</b><span className="muted">Rs {num(x.amount)}</span></span> : <span className="muted">—</span>;
      },
      total: (l: ItemRow[]) => `Rs ${num(l.reduce((s, r) => s + (r.per.get(m.id)?.amount ?? 0), 0))}`,
    })),
    { label: 'Qty', num: true, cell: (r) => <span className="strong">{num(r.qty, 2)}</span> },
    { label: 'Cost (Rs)', num: true, cell: (r) => <span className="strong">{num(r.amount)}</span>, total: (l) => num(l.reduce((s, r) => s + r.amount, 0)) },
  ];

  const day = openDay ? dayMap.get(openDay) : undefined;
  const unpriced = shown.filter((c) => c.basis === 'none').length;
  const usedCats = [...db.categories].sort((a, b) => a.sort - b.sort).filter((c) => monthCosts.some((o) => items.get(o.move.itemId)?.categoryId === c.id));

  return (
    <div className="xp-detail">
      <button className="xp-back" onClick={onBack}><ArrowLeft size={16} /> All expenses</button>
      <div className="xp-detail-head">
        <div>
          <h2>{heading}</h2>
          <p className="muted">Material &amp; parts issued in {fmtMonth(month)} (Stock OUT) · cost = quantity × purchase rate on that date</p>
        </div>
        <div className="xp-detail-total">
          <span>{cat === 'ALL' && !q ? 'Total cost' : 'Shown'}</span>
          <strong>{money(sumCost(shown))}</strong>
        </div>
      </div>

      <div className="toolbar">
        <Chips options={[{ id: '', label: 'All machines' }, ...machines.map((m) => ({ id: m.id, label: m.name }))]} value={machine} onChange={onMachine} />
        <span className="spacer" />
        <Chips options={[{ id: 'day' as View, label: 'By day' }, { id: 'item' as View, label: 'By item' }]} value={view} onChange={setView} />
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search item…" />
        {usedCats.length > 1 && <Chips options={[{ id: 'ALL', label: 'All' }, ...usedCats.map((c) => ({ id: c.id, label: c.name }))]} value={cat} onChange={setCat} />}
        <span className="summary">
          <b>{view === 'day' ? days.length : itemRows.length}</b> {view === 'day' ? 'days' : 'items'}
          {unpriced > 0 && <> · <b className="text-danger">{unpriced} without a rate (not counted)</b></>}
        </span>
      </div>
      {view === 'day' ? (
        <Sheet cols={dayCols} rows={days} onRowClick={(d) => setOpenDay(d.id)} empty={`No material issued in ${fmtMonth(month)}.`} />
      ) : (
        <Sheet cols={itemCols} rows={itemRows} empty={`No material issued in ${fmtMonth(month)}.`} />
      )}
      {day && (
        <Modal title={`${fmtDate(day.id)} (${dayName(day.id)}) — ${heading}`} onClose={() => setOpenDay(null)} width={820} footer={<><span className="spacer" /><button className="btn btn-primary" onClick={() => setOpenDay(null)}>Close</button></>}>
          <Sheet
            cols={[
              { label: 'Machine', cell: (c: OutCost) => <span className="strong">{mName(c.move.machineId)}</span> },
              { label: 'Category', cell: (c: OutCost) => <span className="muted">{cats.get(items.get(c.move.itemId)!.categoryId)?.name}</span> },
              { label: 'Item', cell: (c: OutCost) => title(items.get(c.move.itemId)!) },
              { label: 'Qty', num: true, cell: (c: OutCost) => <span className="strong">{num(c.move.qty, 2)}</span> },
              { label: 'Unit', cell: (c: OutCost) => <span className="muted">{items.get(c.move.itemId)!.unit}</span> },
              { label: 'Rate', num: true, cell: (c: OutCost) => (c.rate ? <span title={`Rate from: ${c.basis}`}>{num(c.rate, 2)}</span> : <span className="muted">—</span>) },
              { label: 'Cost (Rs)', num: true, cell: (c: OutCost) => <span className="strong">{c.rate ? num(c.amount) : <span className="muted">no rate</span>}</span>, total: (l: OutCost[]) => num(sumCost(l)) },
              { label: 'Note', cell: (c: OutCost) => <span className="muted">{c.move.note}</span> },
            ]}
            rows={sortCosts(day.list)}
            onRowClick={(c) => setEdit(c.move)}
          />
          <p className="hint-line">Click a line to open and correct that Stock OUT entry.</p>
        </Modal>
      )}
      {edit && <MoveForm move={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
