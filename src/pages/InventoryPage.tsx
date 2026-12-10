import { useMemo, useState } from 'react';
import { Plus, Download, SlidersHorizontal, ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { Chips, PageHeader, SearchBox, Sheet, type Col } from '../components/ui';
import { AdjustForm, ItemForm, StockInForm, StockOutForm } from '../components/forms';
import { ItemRegister } from '../components/StockViews';
import { useStore } from '../store/store';
import { byId, isLow, itemSearchText, itemTitle, stockLines, valueRate } from '../store/selectors';
import { FIELD_LABELS } from '../config';
import { matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { FieldKey, Item } from '../types';

export default function InventoryPage() {
  const db = useStore();
  const [view, setView] = useState('ALL');
  const [q, setQ] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [register, setRegister] = useState<string | null>(null);
  const [form, setForm] = useState<{ kind: 'in' | 'out' | 'adj' | 'new'; itemId?: string } | null>(null);
  useLinkParams(['item', 'filter', 'q'], (p) => {
    if (p.get('item')) setRegister(p.get('item'));
    if (p.get('filter') === 'low') setView('LOW');
    if (p.get('q')) setQ(p.get('q')!);
  });

  const cats = useMemo(() => [...db.categories].sort((a, b) => a.sort - b.sort), [db.categories]);
  const catMap = useMemo(() => byId(db.categories), [db.categories]);
  const companies = useMemo(() => byId(db.companies), [db.companies]);
  const lines = useMemo(() => stockLines(db), [db]);
  const bal = (i: Item) => lines.get(i.id)?.balance ?? 0;
  const low = (i: Item) => i.active && isLow(i, bal(i));
  const vrate = (i: Item) => valueRate(db, i);

  const current = cats.find((c) => c.id === view);
  const rows = db.items
    .filter((i) => i.active || showOld)
    .filter((i) => (view === 'ALL' ? true : view === 'LOW' ? low(i) : i.categoryId === view))
    .filter((i) => matches(q, itemSearchText(i, catMap), companies.get(i.companyId ?? '')?.name))
    .sort(
      (a, b) =>
        (catMap.get(a.categoryId)?.sort ?? 99) - (catMap.get(b.categoryId)?.sort ?? 99) ||
        (a.group ?? '').localeCompare(b.group ?? '') ||
        itemTitle(a, catMap.get(a.categoryId)).localeCompare(itemTitle(b, catMap.get(b.categoryId)), undefined, { numeric: true }),
    );
  const totalValue = rows.reduce((s, i) => s + bal(i) * vrate(i).rate, 0);
  const lowCount = db.items.filter(low).length;

  // the item's own fields when one category is open, otherwise one "Item" column
  const fieldCols: Col<Item>[] = current
    ? current.fields.map((k: FieldKey) => ({ label: FIELD_LABELS[k], cell: (i: Item) => <span className={k === 'code' || k === 'name' ? 'strong' : ''}>{(i as unknown as Record<string, string | undefined>)[k] ?? ''}</span> }))
    : [
        { label: 'Category', cell: (i) => <span className="muted">{catMap.get(i.categoryId)?.name}</span> },
        { label: 'Item', cell: (i) => <span className="strong">{i.group ? <span className="muted" style={{ fontWeight: 400 }}>{i.group} · </span> : null}{itemTitle(i, catMap.get(i.categoryId))}</span> },
      ];
  const cols: Col<Item>[] = [
    ...fieldCols,
    { label: 'Opening', num: true, phoneHide: true, cell: (i) => <span className="muted">{num(lines.get(i.id)?.opening ?? 0, 2)}</span> },
    { label: 'IN', num: true, cell: (i) => (lines.get(i.id)?.in ? <span className="text-green">+{num(lines.get(i.id)!.in, 2)}</span> : <span className="muted">—</span>) },
    { label: 'OUT', num: true, cell: (i) => (lines.get(i.id)?.out ? `−${num(lines.get(i.id)!.out, 2)}` : <span className="muted">—</span>) },
    {
      label: 'Other',
      num: true,
      phoneHide: true,
      cell: (i) => {
        const l = lines.get(i.id);
        const o = Math.round(((l?.adjust ?? 0) - (l?.returned ?? 0) + (l?.floor ?? 0)) * 100) / 100;
        return o ? <span title="Returns to company, stock corrections and floor exchange">{o > 0 ? '+' : '−'}{num(Math.abs(o), 2)}</span> : <span className="muted">—</span>;
      },
    },
    {
      label: 'Balance',
      num: true,
      cell: (i) => (
        <span className={low(i) ? 'text-danger strong' : 'strong'}>
          {low(i) && <span className="badge badge-red" style={{ marginRight: 6 }}>Low</span>}
          {num(bal(i), 2)}
          {i.unit && <span className="muted" style={{ fontWeight: 400 }}> {i.unit}</span>}
        </span>
      ),
    },
    { label: 'Rate', num: true, phoneHide: true, cell: (i) => { const v = vrate(i); return v.rate ? <span title={`Latest ${v.basis} rate`}>{num(v.rate, 2)}</span> : <span className="muted">—</span>; } },
    { label: 'Value', num: true, cell: (i) => num(bal(i) * vrate(i).rate), total: () => num(totalValue) },
    { label: 'Company', phoneHide: true, cell: (i) => <span className="muted">{companies.get(i.companyId ?? '')?.name}</span> },
    {
      label: ' ',
      cell: (i) => (
        <span onClick={(e) => e.stopPropagation()}>
          <button className="btn" onClick={() => setForm({ kind: 'in', itemId: i.id })}>IN</button>{' '}
          <button className="btn" onClick={() => setForm({ kind: 'out', itemId: i.id })}>OUT</button>
        </span>
      ),
      className: () => 'act',
    },
  ];

  const exportCSV = () =>
    downloadCSV(
      `stock-${today()}.csv`,
      ['Category', 'Group', 'Item', 'Size', 'Type', 'Code', 'Description', 'GAZ', 'Unit', 'Opening', 'IN', 'OUT', 'Returned', 'Adjusted', 'Balance', 'Rate', 'Rate basis', 'Value', 'Company', 'Low stock at'],
      rows.map((i) => {
        const l = lines.get(i.id)!;
        const v = vrate(i);
        return [catMap.get(i.categoryId)?.name ?? '', i.group ?? '', i.name ?? '', i.size ?? '', i.type ?? '', i.code ?? '', i.description ?? '', i.gaz ?? '', i.unit ?? '', l.opening, l.in, l.out, l.returned, l.adjust, l.balance, v.rate, v.basis, l.balance * v.rate, companies.get(i.companyId ?? '')?.name ?? '', i.minQty ?? ''];
      }),
    );

  return (
    <>
      <PageHeader
        title="Inventory"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn" onClick={() => setForm({ kind: 'adj' })}><SlidersHorizontal size={16} /> Adjustment / return</button>
            <button className="btn" onClick={() => setForm({ kind: 'new' })}><Plus size={16} /> Add item</button>
            <button className="btn" onClick={() => setForm({ kind: 'out' })}><ArrowUpFromLine size={16} /> Stock OUT</button>
            <button className="btn btn-primary" onClick={() => setForm({ kind: 'in' })}><ArrowDownToLine size={16} /> Stock IN</button>
          </>
        }
      />
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Find item — seq 357, 5mm cup, zari 1507, fork l" />
        <label className="row small" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Show items not in use
        </label>
        <span className="summary">
          {rows.length} items · Stock value <b>{money(totalValue)}</b>
          {lowCount > 0 && <> · <button className="link-btn text-danger" onClick={() => setView('LOW')}>{lowCount} low</button></>}
        </span>
      </div>
      <div className="toolbar">
        <Chips
          options={[
            { id: 'ALL', label: 'All', count: db.items.filter((i) => i.active).length },
            ...cats.map((c) => ({ id: c.id, label: c.name, count: db.items.filter((i) => i.active && i.categoryId === c.id).length })),
            { id: 'LOW', label: '⚠ Low stock', count: lowCount },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      <Sheet cols={cols} rows={rows} dense onRowClick={(i) => setRegister(i.id)} rowClass={(i) => (i.active ? '' : 'row-off')} empty={q ? 'No item matches your search.' : view === 'LOW' ? 'No item is low right now.' : 'No items yet — click “Add item”.'} />
      <p className="hint-line">
        Balance = Opening + IN − OUT ± Other (returns and corrections). Value = Balance × the latest purchase rate (or rate-list / opening rate if never bought) — an estimate only. Click a row for the item’s full history.
      </p>

      {register && <ItemRegister itemId={register} onClose={() => setRegister(null)} />}
      {form?.kind === 'in' && <StockInForm itemId={form.itemId} onClose={() => setForm(null)} />}
      {form?.kind === 'out' && <StockOutForm itemId={form.itemId} onClose={() => setForm(null)} />}
      {form?.kind === 'adj' && <AdjustForm onClose={() => setForm(null)} />}
      {form?.kind === 'new' && <ItemForm categoryId={current?.id} onClose={() => setForm(null)} />}
    </>
  );
}
