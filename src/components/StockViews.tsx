// Shared views: the list of stock movements, an item's full history, and a company's ledger.

import { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Pencil, SlidersHorizontal, Wallet, Download, Printer } from 'lucide-react';
import { StatementModal } from './StatementModal';
import { Badge, Modal, Sheet, type Col } from './ui';
import { AdjustForm, CompanyForm, EntryForm, ItemForm, MoveForm, StockInForm, StockOutForm } from './forms';
import { useStore } from '../store/store';
import { byId, companyAccounts, companyLedger, exchangeDelta, isLow, itemLabel, itemTitle, moveAmount, moveDelta, rateLines, stockLines, valueRate } from '../store/selectors';
import { ExchangeForm } from './exchangeForms';
import { FIELD_LABELS } from '../config';
import { fmtShort, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { ExchangeEntry, Move } from '../types';

export const KIND_LABEL: Record<Move['kind'], string> = { IN: 'IN', OUT: 'OUT', RETURN: 'RETURN', ADJ: 'ADJUST' };

/* ======================= Movement list ======================= */
export function MovesSheet({ moves, show, empty, colored }: { moves: Move[]; show: 'in' | 'out' | 'all'; empty?: string; colored?: boolean }) {
  const db = useStore();
  const [edit, setEdit] = useState<Move | null>(null);
  const items = useMemo(() => byId(db.items), [db.items]);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const companies = useMemo(() => byId(db.companies), [db.companies]);
  const machines = useMemo(() => byId(db.machines), [db.machines]);
  const label = (m: Move) => {
    const it = items.get(m.itemId);
    return it ? itemLabel(it, cats) : '?';
  };
  const unit = (m: Move) => items.get(m.itemId)?.unit ?? '';

  const cols: Col<Move>[] = [
    { label: 'Date', cell: (m) => <span className="nowrap">{fmtShort(m.date)}</span> },
    ...(show === 'all' ? [{ label: 'Type', cell: (m: Move) => <Badge>{KIND_LABEL[m.kind]}</Badge> }] : []),
    ...(show !== 'out' ? [{ label: 'Bill', cell: (m: Move) => m.billNo ?? '' }, { label: 'Company', cell: (m: Move) => (m.companyId ? companies.get(m.companyId)?.name : '') }] : []),
    { label: 'Item', cell: (m) => <span className="strong">{label(m)}</span> },
    {
      label: 'Qty',
      num: true,
      cell: (m) => (
        <span className={moveDelta(m) > 0 ? 'text-green strong' : colored ? 'text-danger strong' : 'strong'}>
          {show === 'all' ? (moveDelta(m) > 0 ? '+' : '−') : ''}
          {num(Math.abs(m.qty), 2)} <span className="muted" style={{ fontWeight: 400 }}>{unit(m)}</span>
        </span>
      ),
    },
    ...(show !== 'out'
      ? [
          { label: 'Rate', num: true, cell: (m: Move) => (m.rate !== undefined ? num(m.rate, 2) : '') },
          { label: 'Amount', num: true, cell: (m: Move) => (m.kind === 'IN' || m.kind === 'RETURN' ? num(moveAmount(m)) : ''), total: (l: Move[]) => num(l.reduce((s, m) => s + (m.kind === 'IN' ? moveAmount(m) : m.kind === 'RETURN' ? -moveAmount(m) : 0), 0)) },
        ]
      : []),
    ...(show !== 'in' ? [{ label: 'Machine', cell: (m: Move) => (m.machineId ? <span className="strong">{machines.get(m.machineId)?.name}</span> : '') }] : []),
    { label: 'Notes', cell: (m) => <span className="muted">{m.note}</span> },
  ];
  return (
    <>
      <Sheet cols={cols} rows={moves} onRowClick={(m) => setEdit(m)} empty={empty ?? 'No entries'} rowClass={colored ? (m) => (moveDelta(m) > 0 ? 'row-in' : 'row-out') : undefined} />
      {edit && <MoveForm move={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

/* ======================= Item history (stock register) ======================= */
export function ItemRegister({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const db = useStore();
  const [form, setForm] = useState<'in' | 'out' | 'adj' | 'edit' | null>(null);
  const [edit, setEdit] = useState<Move | null>(null);
  const [fx, setFx] = useState<ExchangeEntry | null>(null);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const companies = useMemo(() => byId(db.companies), [db.companies]);
  const machines = useMemo(() => byId(db.machines), [db.machines]);
  const item = db.items.find((i) => i.id === itemId);
  if (!item) return null;
  const cat = cats.get(item.categoryId);
  const line = stockLines(db).get(item.id)!;
  const vr = valueRate(db, item);
  const rateRows = rateLines({ rates: db.rates.filter((r) => r.itemId === item.id) }, today());

  let bal = item.openingQty || 0;
  type R = { id: string; date: string; type: string; who: string; bill: string; inQ: number; outQ: number; bal: number; rate?: number; note?: string; move?: Move; fx?: ExchangeEntry };
  const rows: R[] = [{ id: 'open', date: '', type: 'OPENING', who: '', bill: '', inQ: item.openingQty || 0, outQ: 0, bal, rate: item.openingRate }];
  const partners = byId(db.partners);
  const lines = [
    ...db.moves.filter((x) => x.itemId === item.id).map((m) => ({ date: m.date, m, e: undefined as ExchangeEntry | undefined })),
    ...db.exchange.filter((x) => x.itemId === item.id).map((e) => ({ date: e.date, m: undefined as Move | undefined, e })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  for (const { m, e } of lines) {
    const d = m ? moveDelta(m) : exchangeDelta(e!);
    bal = Math.round((bal + d) * 100) / 100;
    rows.push(
      m
        ? {
            id: m.id,
            date: m.date,
            type: KIND_LABEL[m.kind],
            who: m.kind === 'OUT' ? `Machine ${machines.get(m.machineId ?? '')?.name ?? ''}` : m.companyId ? companies.get(m.companyId)?.name ?? '' : '',
            bill: m.billNo ?? '',
            inQ: d > 0 ? d : 0,
            outQ: d < 0 ? -d : 0,
            bal,
            rate: m.rate,
            note: m.note,
            move: m,
          }
        : { id: e!.id, date: e!.date, type: e!.kind === 'SENT' ? 'EXCHANGE OUT' : 'EXCHANGE IN', who: partners.get(e!.partnerId)?.name ?? '', bill: '', inQ: d > 0 ? d : 0, outQ: d < 0 ? -d : 0, bal, rate: e!.rate, note: e!.note, fx: e },
    );
  }

  return (
    <>
      <Modal
        title={`${cat?.name ?? ''} — ${item.group ? `${item.group} · ` : ''}${itemTitle(item, cat)}`}
        onClose={onClose}
        width={900}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setForm('edit')}><Pencil size={14} /> Edit item</button>
            <button className="btn btn-ghost" onClick={() => setForm('adj')}><SlidersHorizontal size={14} /> Adjustment / return</button>
            <span className="spacer" />
            <button className="btn" onClick={() => setForm('in')}><ArrowDownToLine size={15} /> Stock IN</button>
            <button className="btn" onClick={() => setForm('out')}><ArrowUpFromLine size={15} /> Stock OUT</button>
            <button className="btn btn-primary" onClick={onClose}>Close</button>
          </>
        }
      >
        <div className="calc" style={{ marginBottom: 12 }}>
          <div><span>In stock now</span><strong className={isLow(item, line.balance) ? 'text-danger' : 'text-green'}>{num(line.balance, 2)} {item.unit ?? ''}</strong></div>
          <div><span>Opening + IN − OUT ± other</span><strong>{num(line.opening, 2)} + {num(line.in, 2)} − {num(line.out, 2)}{line.returned || line.adjust || line.exchange ? ` ${line.adjust - line.returned + line.exchange >= 0 ? '+' : '−'} ${num(Math.abs(line.adjust - line.returned + line.exchange), 2)}` : ''}</strong></div>
          <div><span>Latest rate ({vr.basis})</span><strong>{vr.rate ? money(vr.rate) : '—'}</strong></div>
          <div><span>Usual company</span><strong>{item.companyId ? companies.get(item.companyId)?.name : '—'}</strong></div>
          <div><span>Low stock at</span><strong>{item.minQty ? num(item.minQty) : '—'}</strong></div>
        </div>
        <div className="item-fields">
          {(cat?.fields ?? []).map((k) => {
            const v = (item as unknown as Record<string, string | undefined>)[k];
            return v ? <span key={k}><b>{FIELD_LABELS[k]}:</b> {v}</span> : null;
          })}
        </div>
        <Sheet
          cols={[
            { label: 'Date', cell: (r) => <span className="nowrap">{r.date ? fmtShort(r.date) : '—'}</span> },
            { label: 'Type', cell: (r) => (r.type === 'OPENING' ? <span className="muted">Opening stock</span> : <Badge>{r.type}</Badge>) },
            { label: 'Company / machine', cell: (r) => r.who },
            { label: 'Bill', cell: (r) => r.bill },
            { label: 'IN', num: true, cell: (r) => (r.inQ ? <span className="text-green">{num(r.inQ, 2)}</span> : '') },
            { label: 'OUT', num: true, cell: (r) => (r.outQ ? num(r.outQ, 2) : '') },
            { label: 'BALANCE', num: true, cell: (r) => <span className="strong">{num(r.bal, 2)}</span> },
            { label: 'Rate', num: true, cell: (r) => (r.rate !== undefined ? num(r.rate, 2) : '') },
            { label: 'Notes', cell: (r) => <span className="muted">{r.note}</span> },
          ]}
          rows={rows}
          onRowClick={(r) => (r.move ? setEdit(r.move) : r.fx ? setFx(r.fx) : undefined)}
        />
        {rateRows.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div className="field-label" style={{ marginBottom: 6 }}>Current rates (earlier rates: Rate List page)</div>
            <div className="rate-hist">
              {rateRows.map((l) => (
                <span key={l.key}>{l.companyId ? companies.get(l.companyId)?.name : 'Any'}: <b>{money(l.current.rate)}</b> <span className="muted">since {fmtShort(l.current.effectiveDate)}</span></span>
              ))}
            </div>
          </div>
        )}
        <p className="hint-line">Click a line to open and correct that entry.</p>
      </Modal>
      {form === 'in' && <StockInForm itemId={item.id} onClose={() => setForm(null)} />}
      {form === 'out' && <StockOutForm itemId={item.id} onClose={() => setForm(null)} />}
      {form === 'adj' && <AdjustForm itemId={item.id} onClose={() => setForm(null)} />}
      {form === 'edit' && <ItemForm item={item} onClose={() => setForm(null)} />}
      {edit && <MoveForm move={edit} onClose={() => setEdit(null)} />}
      {fx && <ExchangeForm entry={fx} partnerId={fx.partnerId} onClose={() => setFx(null)} />}
    </>
  );
}

/* ======================= Company ledger ======================= */
export function CompanyLedger({ companyId, onClose }: { companyId: string; onClose: () => void }) {
  const db = useStore();
  const [form, setForm] = useState<'pay' | 'adj' | 'in' | 'edit' | 'print' | null>(null);
  const [edit, setEdit] = useState<{ kind: 'move' | 'entry'; id: string } | null>(null);
  const company = db.companies.find((c) => c.id === companyId);
  const acc = useMemo(() => companyAccounts(db).get(companyId), [db, companyId]);
  const rows = useMemo(() => companyLedger(db, companyId), [db, companyId]);
  if (!company || !acc) return null;

  const exportCSV = () =>
    downloadCSV(
      `ledger-${company.name}-${today()}.csv`,
      ['Sr', 'Date', 'Bill', 'Description', 'Item / Code', 'Size', 'Qty', 'Rate', 'Credit', 'Debit', 'Balance'],
      rows.map((r, i) => [i + 1, r.date, r.bill, r.description, r.item, r.size, r.qty ?? '', r.rate ?? '', r.credit || '', r.debit || '', r.balance]),
    );

  const editMove = edit?.kind === 'move' ? db.moves.find((m) => m.id === edit.id) : undefined;
  const editEntry = edit?.kind === 'entry' ? db.entries.find((e) => e.id === edit.id) : undefined;

  return (
    <>
      <Modal
        title={`${company.name} — account`}
        onClose={onClose}
        width={1040}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setForm('edit')}><Pencil size={14} /> Edit company</button>
            <button className="btn btn-ghost" onClick={() => setForm('adj')}><SlidersHorizontal size={14} /> Ledger adjustment</button>
            <button className="btn btn-ghost" onClick={exportCSV}><Download size={14} /> Excel</button>
            <button className="btn btn-ghost" onClick={() => setForm('print')}><Printer size={14} /> Print / PDF</button>
            <span className="spacer" />
            <button className="btn" onClick={() => setForm('in')}><ArrowDownToLine size={15} /> Stock IN</button>
            <button className="btn" onClick={() => setForm('pay')}><Wallet size={15} /> Record payment</button>
            <button className="btn btn-primary" onClick={onClose}>Close</button>
          </>
        }
      >
        <div className="calc" style={{ marginBottom: 12 }}>
          <div><span>Opening balance</span><strong>{money(acc.opening)}</strong></div>
          <div><span>Total purchases (credit)</span><strong>{money(acc.purchases + acc.adjustCredit)}</strong></div>
          <div><span>Total payments</span><strong>{money(acc.payments)}</strong></div>
          {(acc.returns > 0 || acc.adjustDebit > 0) && <div><span>Returns / other debit</span><strong>{money(acc.returns + acc.adjustDebit)}</strong></div>}
          <div><span>Payable now</span><strong className={acc.balance > 0 ? 'text-danger' : 'text-green'}>{money(acc.balance)}</strong></div>
        </div>
        <Sheet
          cols={[
            { label: 'Date', cell: (r) => <span className="nowrap">{r.date ? fmtShort(r.date) : '—'}</span> },
            { label: 'Bill', cell: (r) => r.bill },
            { label: 'Description', cell: (r) => r.description },
            { label: 'Item / Code', cell: (r) => <span className="strong">{r.item}</span> },
            { label: 'Size', cell: (r) => r.size },
            { label: 'Qty', num: true, cell: (r) => (r.qty !== undefined ? num(r.qty, 2) : '') },
            { label: 'Rate', num: true, cell: (r) => (r.rate !== undefined ? num(r.rate, 2) : '') },
            { label: 'Credit', num: true, cell: (r) => (r.credit ? num(r.credit) : ''), total: (l) => num(l.reduce((s, r) => s + r.credit, 0)) },
            { label: 'Debit', num: true, cell: (r) => (r.debit ? <span className="text-green">{num(r.debit)}</span> : ''), total: (l) => num(l.reduce((s, r) => s + r.debit, 0)) },
            { label: 'Balance', num: true, cell: (r) => <span className="strong">{num(r.balance)}</span>, total: (l) => num(l.length ? l[l.length - 1].balance : 0) },
          ]}
          rows={rows}
          onRowClick={(r) => (r.source.kind === 'opening' ? setForm('edit') : setEdit({ kind: r.source.kind, id: r.source.id }))}
          empty="No entries yet — record a Stock IN or a payment."
        />
        <p className="hint-line">Balance = previous balance + Credit − Debit. Material received (Stock IN) is a CREDIT, payments are a DEBIT. Click a line to open and correct it.</p>
      </Modal>
      {form === 'pay' && <EntryForm companyId={company.id} onClose={() => setForm(null)} />}
      {form === 'adj' && <EntryForm companyId={company.id} kind="ADJUSTMENT" onClose={() => setForm(null)} />}
      {form === 'in' && <StockInForm companyId={company.id} onClose={() => setForm(null)} />}
      {form === 'edit' && <CompanyForm company={company} onClose={() => setForm(null)} />}
      {form === 'print' && <StatementModal party="company" id={company.id} onClose={() => setForm(null)} />}
      {editMove && <MoveForm move={editMove} onClose={() => setEdit(null)} />}
      {editEntry && <EntryForm entry={editEntry} onClose={() => setEdit(null)} />}
    </>
  );
}
