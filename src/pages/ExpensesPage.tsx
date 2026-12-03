import { useMemo, useState } from 'react';
import { ChevronRight, Download, Plus, Settings2, ArrowUpFromLine } from 'lucide-react';
import { Chips, Modal, MonthPick, PageHeader, Sheet } from '../components/ui';
import { ExpenseForm } from '../components/expenseForm';
import { MachineUsage } from '../components/MachineUsage';
import { MachinesForm, StockOutForm } from '../components/forms';
import { useStore } from '../store/store';
import { byId, closingOf, itemTitle, outCosts, round2, sumCost, type OutCost } from '../store/selectors';
import { notify } from '../components/ui/toast';
import { currentMonth, fmtMonth, fmtShort, money, num } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Expense } from '../types';

type Tab = 'month' | 'history';
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** All factory expenses for a month in one place:
 *  daily expenses (diesel, electricity, mechanic…) grouped by category, and
 *  machine expenses (material & parts issued through Stock OUT) per machine, then a grand total. */
export default function ExpensesPage() {
  const db = useStore();
  const [tab, setTab] = useState<Tab>('month');
  const [month, setMonth] = useState(currentMonth());
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [machine, setMachine] = useState<string | null>(null); // null = list, '' = all machines, id = one machine
  const [form, setForm] = useState<Expense | 'new' | 'machines' | 'out' | null>(null);
  useLinkParams(['month', 'open', 'machine'], (p) => {
    const e = db.expenses.find((x) => x.id === p.get('open'));
    const m = e?.date.slice(0, 7) ?? p.get('month');
    if (m) setMonth(m);
    setTab('month');
    setMachine(p.has('machine') ? (p.get('machine') === 'all' ? '' : p.get('machine')!) : null);
    if (e) setForm(e);
  });

  const machinesById = useMemo(() => byId(db.machines), [db.machines]);
  const items = useMemo(() => byId(db.items), [db.items]);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const outs = useMemo(() => outCosts(db, month), [db, month]);
  const closed = closingOf(db, month);
  const daily = db.expenses.filter((e) => e.date.slice(0, 7) === month);

  // daily expenses: one row per category
  const groups = [...new Set(daily.map((e) => e.category))]
    .map((name) => {
      const list = daily.filter((e) => e.category === name).sort((a, b) => b.date.localeCompare(a.date));
      return { name, list, amount: sumCost(list) };
    })
    .sort((a, b) => b.amount - a.amount);
  const dailyTotal = sumCost(daily);

  // machine expenses: one row per machine (plus any Stock OUT without a machine, so totals match)
  const machineRows = [
    ...db.machines.filter((m) => m.active || outs.some((o) => o.move.machineId === m.id)).map((m) => ({ id: m.id, name: `Machine ${m.name}` })),
    ...(outs.some((o) => !o.move.machineId || !machinesById.has(o.move.machineId)) ? [{ id: '?', name: 'No machine' }] : []),
  ].map((m) => {
    const list = outs.filter((o) => (m.id === '?' ? !o.move.machineId || !machinesById.has(o.move.machineId) : o.move.machineId === m.id));
    const byCat = new Map<string, number>();
    for (const o of list) {
      const c = cats.get(items.get(o.move.itemId)?.categoryId ?? '')?.name ?? 'Other';
      byCat.set(c, (byCat.get(c) ?? 0) + o.amount);
    }
    // closed month: its Stock OUT rows were cleared, the totals are kept with the closing
    const closedAmt = closed?.summary.materials.byMachine[m.id === '?' ? '' : m.id] ?? 0;
    for (const [cid, a] of Object.entries(closed?.summary.materials.byMachineCategory[m.id === '?' ? '' : m.id] ?? {})) {
      const c = cats.get(cid)?.name ?? 'Other';
      byCat.set(c, (byCat.get(c) ?? 0) + a);
    }
    return { ...m, list, amount: round2(sumCost(list) + closedAmt), days: new Set(list.map((o) => o.move.date)).size, byCat: [...byCat].sort((a, b) => b[1] - a[1]) };
  });
  const machineTotal = round2(sumCost(outs) + (closed?.summary.materials.total ?? 0));
  const grandTotal = dailyTotal + machineTotal;
  const unpriced = outs.filter((o) => o.basis === 'none').length;

  // all months
  type MonthRow = { id: string; daily: number; machines: number };
  const history: MonthRow[] = useMemo(() => {
    const all = outCosts(db);
    const ids = [...new Set([...db.expenses.map((e) => e.date.slice(0, 7)), ...all.map((o) => o.move.date.slice(0, 7)), ...db.closings.map((c) => c.id)])].sort((a, b) => b.localeCompare(a));
    return ids.map((id) => ({
      id,
      daily: sumCost(db.expenses.filter((e) => e.date.slice(0, 7) === id)),
      machines: round2(sumCost(all.filter((o) => o.move.date.slice(0, 7) === id)) + (closingOf(db, id)?.summary.materials.total ?? 0)),
    }));
  }, [db]);

  const exportCSV = () => {
    if (tab === 'history') {
      downloadCSV('expenses-by-month.csv', ['Month', 'Daily expenses', 'Machine expenses', 'Total'], history.map((m) => [m.id, m.daily, m.machines, m.daily + m.machines]));
      return;
    }
    const itemName = (o: OutCost) => {
      const it = items.get(o.move.itemId);
      return it ? `${cats.get(it.categoryId)?.name ?? ''} · ${itemTitle(it, cats.get(it.categoryId))}` : '';
    };
    downloadCSV(`expenses-${month}.csv`, ['Type', 'Date', 'Category / Machine', 'Description / Item', 'Qty', 'Rate', 'Amount', 'Notes'], [
      ...[...daily].sort((a, b) => a.date.localeCompare(b.date)).map((e) => ['Daily', e.date, e.category, e.description ?? '', '', '', e.amount, e.note ?? '']),
      ...[...outs].sort((a, b) => a.move.date.localeCompare(b.move.date)).map((o) => ['Machine', o.move.date, machinesById.get(o.move.machineId ?? '')?.name ?? '', itemName(o), o.move.qty, o.rate, o.amount, o.move.note ?? '']),
    ]);
  };

  const group = groups.find((g) => g.name === openCat);

  return (
    <>
      <PageHeader
        title="Expenses"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> Add expense</button>
          </>
        }
      />
      <div className="xp-bar">
        {tab === 'month' ? <MonthPick month={month} onChange={setMonth} /> : <span className="muted">Every month, newest first</span>}
        <span className="spacer" />
        <Chips options={[{ id: 'month' as Tab, label: 'Month' }, { id: 'history' as Tab, label: 'All months' }]} value={tab} onChange={(t) => { setTab(t); setMachine(null); }} />
      </div>

      {tab === 'history' ? (
        <div className="xp">
          <Sheet
            numbered={false}
            rows={history}
            onRowClick={(m) => { setMonth(m.id); setTab('month'); }}
            empty="No expenses yet."
            cols={[
              { label: 'Month', cell: (m: MonthRow) => <span className="strong">{fmtMonth(m.id)}</span> },
              { label: 'Daily expenses', num: true, cell: (m: MonthRow) => num(m.daily) },
              { label: 'Machine expenses', num: true, cell: (m: MonthRow) => num(m.machines) },
              { label: 'Total (Rs)', num: true, cell: (m: MonthRow) => <span className="strong">{num(m.daily + m.machines)}</span> },
            ]}
          />
        </div>
      ) : machine !== null ? (
        <MachineUsage month={month} machine={machine} onMachine={setMachine} onBack={() => setMachine(null)} />
      ) : (
        <div className="xp">
          <section className="xp-section">
            <header className="xp-head">
              <div>
                <h2>Daily expenses</h2>
                <p>Diesel, electricity, mechanic, transport and other running costs</p>
              </div>
              <button className="link-btn" onClick={() => setForm('new')}><Plus size={15} /> Add</button>
            </header>
            {groups.length === 0 ? (
              <p className="xp-empty">No daily expenses in {fmtMonth(month)}.</p>
            ) : (
              <ul className="xp-list">
                {groups.map((g) => (
                  <li key={g.name}>
                    <button type="button" onClick={() => setOpenCat(g.name)}>
                      <span className="xp-name">
                        {g.name}
                        <small>{plural(g.list.length, 'entry', 'entries')} · last on {fmtShort(g.list[0].date)}</small>
                      </span>
                      <span className="xp-amt">{money(g.amount)}</span>
                      <ChevronRight size={16} className="xp-chev" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="xp-sub"><span>Daily expenses subtotal</span><strong>{money(dailyTotal)}</strong></div>
          </section>

          <section className="xp-section">
            <header className="xp-head">
              <div>
                <h2>Machine expenses</h2>
                <p>Material &amp; parts issued to each machine through Stock OUT (quantity × purchase rate)</p>
              </div>
              <span className="xp-head-links">
                <button className="link-btn" onClick={() => setForm('out')}><ArrowUpFromLine size={15} /> Stock OUT</button>
                <button className="link-btn" onClick={() => setForm('machines')}><Settings2 size={15} /> Machines</button>
              </span>
            </header>
            {machineRows.length === 0 ? (
              <p className="xp-empty">No machines yet.</p>
            ) : (
              <ul className="xp-list">
                {machineRows.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => (closed && !m.list.length ? notify(`${fmtMonth(month)} is closed — its day-by-day material list is in the yearly Excel (that month's tab).`) : setMachine(m.id === '?' ? '' : m.id))}>
                      <span className="xp-name">
                        {m.name}
                        <small>
                          {m.amount ? `${closed ? 'Closed month' : plural(m.days, 'day')} · ${m.byCat.slice(0, 3).map(([c, a]) => `${c} ${num(a)}`).join(' · ')}` : 'Nothing issued this month'}
                        </small>
                      </span>
                      <span className={`xp-amt ${m.amount ? '' : 'muted'}`}>{money(m.amount)}</span>
                      <ChevronRight size={16} className="xp-chev" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {unpriced > 0 && <p className="xp-warn">{plural(unpriced, 'Stock OUT entry', 'Stock OUT entries')} without a rate — not counted. Add a rate for those items.</p>}
            <div className="xp-sub"><span>Machine expenses subtotal</span><strong>{money(machineTotal)}</strong></div>
          </section>

          <div className="xp-grand">
            <span>
              Total expenses · {fmtMonth(month)}
              <small>Daily {money(dailyTotal)} + Machines {money(machineTotal)}</small>
            </span>
            <strong>{money(grandTotal)}</strong>
          </div>
          <p className="hint-line">Spare parts and material that go through Stock IN / OUT are counted under Machine expenses — don’t enter them again as a daily expense.</p>
        </div>
      )}

      {group && (
        <Modal
          title={`${group.name} — ${fmtMonth(month)}`}
          onClose={() => setOpenCat(null)}
          width={720}
          footer={<><button className="btn" onClick={() => setForm('new')}><Plus size={15} /> Add expense</button><span className="spacer" /><button className="btn btn-primary" onClick={() => setOpenCat(null)}>Close</button></>}
        >
          <Sheet
            rows={group.list}
            onRowClick={setForm}
            cols={[
              { label: 'Date', cell: (e: Expense) => <span className="nowrap">{fmtShort(e.date)}</span> },
              { label: 'Description', cell: (e: Expense) => e.description },
              { label: 'Amount (Rs)', num: true, cell: (e: Expense) => <span className="strong">{num(e.amount)}</span>, total: (l: Expense[]) => num(sumCost(l)) },
              { label: 'Notes', cell: (e: Expense) => <span className="muted">{e.note}</span> },
            ]}
          />
          <p className="hint-line">Click a line to correct or delete it.</p>
        </Modal>
      )}
      {(form === 'new' || (form && typeof form === 'object')) && <ExpenseForm expense={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
      {form === 'machines' && <MachinesForm onClose={() => setForm(null)} />}
      {form === 'out' && <StockOutForm onClose={() => setForm(null)} />}
    </>
  );
}
