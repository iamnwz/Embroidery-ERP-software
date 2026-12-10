// Entry forms. Each one saves ONE record; stock balance, item history, machine usage and the
// company ledger are all calculated from these records, so nothing has to be entered twice.

import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Calc, Field, FormButtons, Modal, NumInput, Select, confirmAction } from './ui';
import { notify } from './ui/toast';
import { ItemPicker } from './ItemPicker';
import { useStore } from '../store/store';
import { byId, companyAccounts, itemLabel, moveAmount, ratesFor, round2, stockAfter, stockByItem, suggestRate, closedLock } from '../store/selectors';
import { ALL_FIELDS, FIELD_LABELS, PAYMENT_METHODS, UNITS } from '../config';
import { fmtDate, money, num, today, uid } from '../lib/format';
import type { Category, Company, CompanyEntry, FieldKey, Item, Move, Rate } from '../types';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const sortedCompanies = (list: Company[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

function useLookups() {
  const db = useStore();
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const stock = useMemo(() => stockByItem(db), [db]);
  const accounts = useMemo(() => companyAccounts(db), [db]);
  return { db, cats, stock, accounts };
}

/** Footer: Delete (when editing) · Cancel · Save & add next · Save */
export function MoveButtons({ onSave, onClose, onDelete, saved, addNext = true }: { onSave: (next: boolean) => void; onClose: () => void; onDelete?: () => void; saved: number; addNext?: boolean }) {
  return (
    <>
      {onDelete && <button className="btn btn-ghost text-danger" onClick={onDelete}><Trash2 size={14} /> Delete</button>}
      <span className="muted small">{saved > 0 ? `${saved} saved` : ''}</span>
      <span className="spacer" />
      <button className="btn" onClick={onClose}>{saved ? 'Done' : 'Cancel'}</button>
      {addNext && <button className="btn" onClick={() => onSave(true)}>Save & add next</button>}
      <button className="btn btn-primary" onClick={() => onSave(false)}>Save</button>
    </>
  );
}

/** Ask before deleting a movement; refuse if the stock would go below zero */
async function deleteMove(m: Move, what: string, onDone: () => void) {
  const db = useStore.getState();
  if (stockAfter(db, m.itemId, undefined, m.id) < 0) return notify('Cannot delete: the stock of this item would go below zero. Delete or correct the later OUT entries first.', 'error');
  if (!(await confirmAction(`Delete this ${what}? ${m.kind === 'IN' || m.kind === 'RETURN' ? 'Its stock and its company ledger line will both be removed.' : 'Its stock effect will be removed.'}`))) return;
  db.remove('moves', m.id);
  notify('Deleted');
  onDone();
}

/** Opens the right form to view / correct any stock movement */
export function MoveForm({ move, onClose }: { move: Move; onClose: () => void }) {
  if (move.kind === 'IN') return <StockInForm move={move} onClose={onClose} />;
  if (move.kind === 'OUT') return <StockOutForm move={move} onClose={onClose} />;
  return <AdjustForm move={move} onClose={onClose} />;
}

/* ======================= Stock IN ======================= */
export function StockInForm({ move, itemId, companyId, onClose }: { move?: Move; itemId?: string; companyId?: string; onClose: () => void }) {
  const { db, cats, stock, accounts } = useLookups();
  const [f, setF] = useState({
    date: move?.date ?? today(),
    companyId: move?.companyId ?? companyId ?? (itemId ? db.items.find((i) => i.id === itemId)?.companyId : undefined) ?? '',
    billNo: move?.billNo ?? '',
    itemId: move?.itemId ?? itemId ?? '',
    qty: (move?.qty ?? '') as number | '',
    rate: (move?.rate ?? '') as number | '',
    note: move?.note ?? '',
  });
  const [rateTouched, setRateTouched] = useState(!!move);
  const [saved, setSaved] = useState<{ amount: number }[]>([]);
  const [pickerKey, setPickerKey] = useState(0);

  // current rate for this item + company on this date (rate list, else the last purchase)
  const suggestion = useMemo(() => (f.itemId ? suggestRate(db, f.itemId, f.companyId || undefined, f.date) : null), [db, f.itemId, f.companyId, f.date]);
  // fill it in until the user types the bill rate themselves
  useEffect(() => {
    if (rateTouched || !f.itemId) return;
    setF((x) => ({ ...x, rate: suggestion ? suggestion.rate : '' }));
  }, [suggestion, f.itemId, rateTouched]);
  const differs = suggestion !== null && f.rate !== '' && Number(f.rate) !== suggestion.rate;
  const rateHint = !f.itemId
    ? undefined
    : !suggestion
      ? (move ? 'Rate saved on this entry' : 'No rate on the rate list yet — type the bill rate')
      : move && f.itemId === move.itemId && Number(f.rate) === move.rate
        ? `Rate saved on this entry${differs ? ` · current rate is ${money(suggestion.rate)}` : ''}`
        : differs
          ? `Bill rate used · current rate is ${money(suggestion.rate)} (${suggestion.source})`
          : `Current rate: ${money(suggestion.rate)} · ${suggestion.source}`;

  const item = db.items.find((i) => i.id === f.itemId);
  const amount = round2((Number(f.qty) || 0) * (Number(f.rate) || 0));
  const draft: Move = { id: move?.id ?? 'draft', date: f.date, kind: 'IN', itemId: f.itemId, qty: Number(f.qty) || 0, companyId: f.companyId, billNo: f.billNo, rate: Number(f.rate) || 0 };
  const stockNow = item ? stockAfter(db, item.id, undefined, move?.id) : 0;
  const balNow = f.companyId ? (accounts.get(f.companyId)?.balance ?? 0) - (move && move.companyId === f.companyId ? moveAmount(move) : 0) : 0;
  const billTotal = saved.reduce((s, x) => s + x.amount, 0);

  const save = (next: boolean) => {
    if (!f.companyId) return notify('Please choose the company', 'error');
    if (!f.itemId) return notify('Please choose the item', 'error');
    if (!f.qty || f.qty <= 0) return notify('Please enter the quantity', 'error');
    if (f.rate === '' || f.rate < 0) return notify('Please enter the rate', 'error');
    if (closedLock(db, f.date, move?.date)) return notify(closedLock(db, f.date, move?.date), 'error');
    if (move && stockAfter(db, f.itemId, { ...draft, id: move.id }) < 0) return notify('This change would make the stock go below zero (later OUT entries already used it).', 'error');
    if (move && move.itemId !== f.itemId && stockAfter(db, move.itemId, undefined, move.id) < 0) return notify('Cannot move this entry to another item: the old item’s stock would go below zero.', 'error');
    const rec: Move = { id: move?.id ?? uid(), date: f.date, kind: 'IN', itemId: f.itemId, qty: Number(f.qty), companyId: f.companyId, billNo: f.billNo.trim() || undefined, rate: Number(f.rate), note: f.note.trim() || undefined };
    db.save('moves', rec);
    notify(`Stock IN saved: +${num(rec.qty, 2)} ${item ? itemLabel(item, cats) : ''} · ${money(amount)} credited to ${db.companies.find((c) => c.id === f.companyId)?.name}`);
    if (next && !move) {
      setSaved((s) => [...s, { amount }]);
      setF({ ...f, itemId: '', qty: '', rate: '', note: '' });
      setRateTouched(false);
      setPickerKey((k) => k + 1);
    } else onClose();
  };

  return (
    <Modal title={move ? 'Edit Stock IN' : 'Stock IN — material received'} onClose={onClose} width={680} footer={<MoveButtons onSave={save} onClose={onClose} saved={saved.length} addNext={!move} onDelete={move ? () => deleteMove(move, 'Stock IN', onClose) : undefined} />}>
      <div className="form">
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Company">
          <Select value={f.companyId} onChange={(v) => setF({ ...f, companyId: v })} placeholder="Choose company…" options={sortedCompanies(db.companies).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Bill No.">
          <input className="input" value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} placeholder="optional" />
        </Field>
        <Field label="Notes">
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <Field label="Item" wide>
          <ItemPicker key={pickerKey} items={db.items} categories={db.categories} stock={stock} value={f.itemId} onChange={(v) => setF({ ...f, itemId: v })} autoFocus={!move && !itemId && !!f.companyId} />
        </Field>
        <Field label={`Quantity${item?.unit ? ` (${item.unit})` : ''}`}>
          <NumInput value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        </Field>
        <Field label="Rate (Rs)" hint={rateHint}>
          <NumInput value={f.rate} onChange={(v) => { setRateTouched(true); setF({ ...f, rate: v }); }} />
        </Field>
        <Calc
          items={[
            ['Total amount', money(amount), 'text-green'],
            ...(item ? ([['Stock', `${num(stockNow, 2)} → ${num(stockNow + (Number(f.qty) || 0), 2)}`]] as [string, string][]) : []),
            ...(f.companyId ? ([['Company balance', `${money(balNow)} → ${money(balNow + amount)}`]] as [string, string][]) : []),
            ...(saved.length ? ([[`This bill so far (${saved.length})`, money(billTotal)]] as [string, string][]) : []),
          ]}
        />
      </div>
      <p className="hint-line">Saving adds the quantity to stock and a CREDIT of the total to the company’s ledger. “Save & add next” keeps the date, company and bill for the next item.</p>
    </Modal>
  );
}

/* ======================= Stock OUT ======================= */
export function StockOutForm({ move, itemId, onClose }: { move?: Move; itemId?: string; onClose: () => void }) {
  const { db, cats, stock } = useLookups();
  const machines = db.machines.filter((m) => m.active || m.id === move?.machineId);
  const [f, setF] = useState({
    date: move?.date ?? today(),
    itemId: move?.itemId ?? itemId ?? '',
    qty: (move?.qty ?? '') as number | '',
    machineId: move?.machineId ?? '',
    note: move?.note ?? '',
  });
  const [saved, setSaved] = useState(0);
  const [pickerKey, setPickerKey] = useState(0);
  const item = db.items.find((i) => i.id === f.itemId);
  const available = item ? stockAfter(db, item.id, undefined, move?.id) : 0;
  const after = round2(available - (Number(f.qty) || 0));

  const save = (next: boolean) => {
    if (!f.itemId) return notify('Please choose the item', 'error');
    if (!f.qty || f.qty <= 0) return notify('Please enter the quantity', 'error');
    if (!f.machineId) return notify('Please choose the machine this material is going to', 'error');
    if (after < 0) return notify(`Only ${num(available, 2)} in stock. Record a Stock IN or an adjustment first.`, 'error');
    if (closedLock(db, f.date, move?.date)) return notify(closedLock(db, f.date, move?.date), 'error');
    const rec: Move = { id: move?.id ?? uid(), date: f.date, kind: 'OUT', itemId: f.itemId, qty: Number(f.qty), machineId: f.machineId, note: f.note.trim() || undefined };
    db.save('moves', rec);
    notify(`Stock OUT saved: −${num(rec.qty, 2)} ${item ? itemLabel(item, cats) : ''} → ${db.machines.find((m) => m.id === f.machineId)?.name}`);
    if (next && !move) {
      setSaved((n) => n + 1);
      setF({ ...f, itemId: '', qty: '', note: '' });
      setPickerKey((k) => k + 1);
    } else onClose();
  };

  return (
    <Modal title={move ? 'Edit Stock OUT' : 'Stock OUT — material issued to a machine'} onClose={onClose} width={640} footer={<MoveButtons onSave={save} onClose={onClose} saved={saved} addNext={!move} onDelete={move ? () => deleteMove(move, 'Stock OUT', onClose) : undefined} />}>
      <div className="form">
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Notes / purpose">
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="optional" />
        </Field>
        <Field label="Machine" wide>
          <div className="machine-pick">
            {machines.map((m) => (
              <button type="button" key={m.id} className={`mbtn ${f.machineId === m.id ? 'on' : ''}`} onClick={() => setF({ ...f, machineId: m.id })}>{m.name}</button>
            ))}
            {machines.length === 0 && <span className="muted small">No machines yet — add them on the Machines page.</span>}
          </div>
        </Field>
        <Field label="Item" wide>
          <ItemPicker key={pickerKey} items={db.items} categories={db.categories} stock={stock} value={f.itemId} onChange={(v) => setF({ ...f, itemId: v })} autoFocus={!move && !itemId} />
        </Field>
        <Field label={`Quantity${item?.unit ? ` (${item.unit})` : ''}`}>
          <NumInput value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        </Field>
        <div />
        {item && <Calc items={[['Available now', num(available, 2)], ['Issuing', num(Number(f.qty) || 0, 2)], ['Left after', num(after, 2), after < 0 ? 'text-danger' : 'text-green']]} />}
      </div>
      <p className="hint-line">Stock OUT reduces stock and is added to the machine’s usage. It does not change any company account. “Save & add next” keeps the date and machine.</p>
    </Modal>
  );
}

/* ======================= Return to company / stock correction ======================= */
export function AdjustForm({ move, itemId, onClose }: { move?: Move; itemId?: string; onClose: () => void }) {
  const { db, stock, accounts } = useLookups();
  const [kind, setKind] = useState<'RETURN' | 'ADJ'>(move?.kind === 'ADJ' ? 'ADJ' : move?.kind === 'RETURN' ? 'RETURN' : 'ADJ');
  const [f, setF] = useState({
    date: move?.date ?? today(),
    itemId: move?.itemId ?? itemId ?? '',
    qty: (move ? Math.abs(move.qty) : '') as number | '',
    direction: (move && move.kind === 'ADJ' && move.qty > 0 ? 'add' : 'remove') as 'add' | 'remove',
    companyId: move?.companyId ?? '',
    billNo: move?.billNo ?? '',
    rate: (move?.rate ?? '') as number | '',
    note: move?.note ?? '',
  });
  const item = db.items.find((i) => i.id === f.itemId);
  const available = item ? stockAfter(db, item.id, undefined, move?.id) : 0;
  const delta = kind === 'ADJ' && f.direction === 'add' ? Number(f.qty) || 0 : -(Number(f.qty) || 0);
  const amount = kind === 'RETURN' ? round2((Number(f.qty) || 0) * (Number(f.rate) || 0)) : 0;
  const bal = f.companyId ? (accounts.get(f.companyId)?.balance ?? 0) + (move?.kind === 'RETURN' && move.companyId === f.companyId ? moveAmount(move) : 0) : 0;

  // suggest the rate of the last purchase from that company for a return
  useEffect(() => {
    if (kind !== 'RETURN' || move || !f.itemId || !f.companyId) return;
    const s = suggestRate(useStore.getState(), f.itemId, f.companyId, f.date);
    if (s) setF((x) => ({ ...x, rate: s.rate }));
  }, [kind, f.itemId, f.companyId, f.date, move]);

  const save = () => {
    if (!f.itemId) return notify('Please choose the item', 'error');
    if (!f.qty || f.qty <= 0) return notify('Please enter the quantity', 'error');
    if (kind === 'RETURN' && !f.companyId) return notify('Please choose the company the material went back to', 'error');
    if (kind === 'ADJ' && !f.note.trim()) return notify('Please write the reason (e.g. EMPTY, counting difference)', 'error');
    if (available + delta < 0) return notify(`Only ${num(available, 2)} in stock.`, 'error');
    if (closedLock(db, f.date, move?.date)) return notify(closedLock(db, f.date, move?.date), 'error');
    const rec: Move =
      kind === 'RETURN'
        ? { id: move?.id ?? uid(), date: f.date, kind: 'RETURN', itemId: f.itemId, qty: Number(f.qty), companyId: f.companyId, billNo: f.billNo.trim() || undefined, rate: Number(f.rate) || 0, note: f.note.trim() || undefined }
        : { id: move?.id ?? uid(), date: f.date, kind: 'ADJ', itemId: f.itemId, qty: delta, note: f.note.trim() };
    db.save('moves', rec);
    notify(kind === 'RETURN' ? `Return saved: stock −${num(rec.qty, 2)}, ${money(amount)} debited from the company` : `Stock corrected by ${delta > 0 ? '+' : ''}${num(delta, 2)}`);
    onClose();
  };

  return (
    <Modal title={move ? 'Edit adjustment / return' : 'Adjustment or return'} onClose={onClose} width={640} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={move ? () => deleteMove(move, kind === 'RETURN' ? 'return' : 'adjustment', onClose) : undefined} />}>
      <div className="form">
        <Field label="What happened?" wide>
          <div className="inout">
            <button type="button" className={kind === 'ADJ' ? 'on-in' : ''} onClick={() => !move && setKind('ADJ')} disabled={!!move && kind !== 'ADJ'}>Stock correction (count / EMPTY)</button>
            <button type="button" className={kind === 'RETURN' ? 'on-out' : ''} onClick={() => !move && setKind('RETURN')} disabled={!!move && kind !== 'RETURN'}>Returned to company</button>
          </div>
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        {kind === 'ADJ' ? (
          <Field label="Change">
            <div className="inout">
              <button type="button" className={f.direction === 'remove' ? 'on-out' : ''} onClick={() => setF({ ...f, direction: 'remove' })}>− Less than recorded</button>
              <button type="button" className={f.direction === 'add' ? 'on-in' : ''} onClick={() => setF({ ...f, direction: 'add' })}>+ More than recorded</button>
            </div>
          </Field>
        ) : (
          <Field label="Company">
            <Select value={f.companyId} onChange={(v) => setF({ ...f, companyId: v })} placeholder="Choose company…" options={sortedCompanies(db.companies).map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
        )}
        <Field label="Item" wide>
          <ItemPicker items={db.items} categories={db.categories} stock={stock} value={f.itemId} onChange={(v) => setF({ ...f, itemId: v })} />
        </Field>
        <Field label="Quantity">
          <NumInput value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        </Field>
        {kind === 'RETURN' ? (
          <Field label="Rate (Rs)" hint="Normally the rate it was bought at">
            <NumInput value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />
          </Field>
        ) : (
          <div />
        )}
        {kind === 'RETURN' && (
          <Field label="Bill / return slip No.">
            <input className="input" value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} />
          </Field>
        )}
        <Field label={kind === 'ADJ' ? 'Reason (required)' : 'Notes'} wide={kind === 'ADJ'}>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={kind === 'ADJ' ? 'e.g. EMPTY cones, counting difference, damaged' : 'e.g. wrong colour'} />
        </Field>
        {item && (
          <Calc
            items={[
              ['Stock', `${num(available, 2)} → ${num(available + delta, 2)}`, available + delta < 0 ? 'text-danger' : ''],
              ...(kind === 'RETURN' && f.companyId ? ([['Company balance', `${money(bal)} → ${money(bal - amount)}`]] as [string, string][]) : []),
              [kind === 'RETURN' ? 'Ledger' : 'Money', kind === 'RETURN' ? `DEBIT ${money(amount)}` : 'No effect on any company'],
            ]}
          />
        )}
      </div>
    </Modal>
  );
}

/* ======================= Company payment / ledger adjustment ======================= */
export function EntryForm({ entry, companyId, kind: kindProp = 'PAYMENT', onClose }: { entry?: CompanyEntry; companyId?: string; kind?: 'PAYMENT' | 'ADJUSTMENT'; onClose: () => void }) {
  const { db, accounts } = useLookups();
  const kind = entry?.kind ?? kindProp;
  const [f, setF] = useState({
    companyId: entry?.companyId ?? companyId ?? '',
    date: entry?.date ?? today(),
    amount: (entry?.amount ?? '') as number | '',
    side: entry?.side ?? ('DEBIT' as 'DEBIT' | 'CREDIT'),
    method: entry?.method ?? 'Cash',
    reference: entry?.reference ?? '',
    note: entry?.note ?? '',
  });
  const bal = f.companyId ? (accounts.get(f.companyId)?.balance ?? 0) - (entry && entry.companyId === f.companyId ? (entry.side === 'CREDIT' ? entry.amount : -entry.amount) : 0) : 0;
  const after = bal + (f.side === 'CREDIT' && kind === 'ADJUSTMENT' ? 1 : -1) * (Number(f.amount) || 0);

  const save = () => {
    if (!f.companyId) return notify('Please choose the company', 'error');
    if (!f.amount || f.amount <= 0) return notify('Please enter the amount', 'error');
    if (kind === 'ADJUSTMENT' && !f.note.trim()) return notify('Please write the reason for the adjustment', 'error');
    if (closedLock(db, f.date, entry?.date)) return notify(closedLock(db, f.date, entry?.date), 'error');
    db.save('entries', {
      id: entry?.id ?? uid(),
      companyId: f.companyId,
      date: f.date,
      kind,
      side: kind === 'PAYMENT' ? 'DEBIT' : f.side,
      amount: Number(f.amount),
      method: kind === 'PAYMENT' ? f.method : undefined,
      reference: f.reference.trim() || undefined,
      note: f.note.trim() || undefined,
    });
    notify(kind === 'PAYMENT' ? `Payment of ${money(Number(f.amount))} saved` : 'Adjustment saved');
    onClose();
  };
  const del = async () => {
    if (!entry || !(await confirmAction(`Delete this ${kind === 'PAYMENT' ? 'payment' : 'adjustment'} of ${money(entry.amount)}? The company balance will change back.`))) return;
    db.remove('entries', entry.id);
    onClose();
  };

  return (
    <Modal title={kind === 'PAYMENT' ? (entry ? 'Edit payment' : 'Payment to company') : entry ? 'Edit ledger adjustment' : 'Ledger adjustment'} onClose={onClose} width={560} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={entry ? del : undefined} />}>
      <div className="form">
        <Field label="Company">
          <Select value={f.companyId} onChange={(v) => setF({ ...f, companyId: v })} placeholder="Choose company…" options={sortedCompanies(db.companies).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        {kind === 'ADJUSTMENT' && (
          <Field label="Type" wide>
            <div className="inout">
              <button type="button" className={f.side === 'DEBIT' ? 'on-in' : ''} onClick={() => setF({ ...f, side: 'DEBIT' })}>DEBIT — we owe less (discount, correction)</button>
              <button type="button" className={f.side === 'CREDIT' ? 'on-out' : ''} onClick={() => setF({ ...f, side: 'CREDIT' })}>CREDIT — we owe more</button>
            </div>
          </Field>
        )}
        <Field label="Amount (Rs)">
          <NumInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
        </Field>
        {kind === 'PAYMENT' ? (
          <Field label="Paid by">
            <div className="machine-pick">
              {PAYMENT_METHODS.map((m) => (
                <button type="button" key={m} className={`mbtn ${f.method === m ? 'on' : ''}`} onClick={() => setF({ ...f, method: m })}>{m}</button>
              ))}
            </div>
          </Field>
        ) : (
          <div />
        )}
        <Field label="Reference / Transaction ID">
          <input className="input" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="optional" />
        </Field>
        <Field label={kind === 'ADJUSTMENT' ? 'Reason (required)' : 'Notes'}>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {f.companyId && <Calc items={[['Balance now', money(bal)], ['After this entry', money(after), after < 0 ? 'text-danger' : 'text-green']]} />}
      </div>
      <p className="hint-line">{kind === 'PAYMENT' ? 'A payment is a DEBIT in the company ledger. It does not change any stock.' : 'Use an adjustment only for corrections that are not a purchase, return or payment. It does not change any stock.'}</p>
    </Modal>
  );
}

/* ======================= Rate list entry ======================= */
export function RateForm({ rate, itemId, companyId, onClose }: { rate?: Rate; itemId?: string; companyId?: string; onClose: () => void }) {
  const { db, cats, stock } = useLookups();
  // a new rate carries on the GAZ of the previous rate for the same item + company (or the item's own GAZ)
  const gazFor = (iid: string, cid: string) => (rate ? rate.gaz : ratesFor(db, iid, cid || null)[0]?.gaz ?? db.items.find((i) => i.id === iid)?.gaz) ?? '';
  const [f, setF] = useState({
    itemId: rate?.itemId ?? itemId ?? '',
    companyId: rate?.companyId ?? companyId ?? '',
    rate: (rate?.rate ?? '') as number | '',
    effectiveDate: rate?.effectiveDate ?? today(),
    gaz: gazFor(rate?.itemId ?? itemId ?? '', rate?.companyId ?? companyId ?? ''),
    note: rate?.note ?? '',
  });
  const history = f.itemId ? ratesFor(db, f.itemId, f.companyId || null) : [];
  const item = db.items.find((i) => i.id === f.itemId);

  const save = () => {
    if (!f.itemId) return notify('Please choose the item', 'error');
    if (f.rate === '' || f.rate < 0) return notify('Please enter the rate', 'error');
    const clash = db.rates.find((r) => r.id !== rate?.id && r.itemId === f.itemId && (r.companyId ?? '') === f.companyId && r.effectiveDate === f.effectiveDate);
    if (clash) return notify(`There is already a rate (${money(clash.rate)}) for this item and company from ${fmtDate(f.effectiveDate)}. Open it to change it, or pick another date.`, 'error');
    db.save('rates', { id: rate?.id ?? uid(), itemId: f.itemId, companyId: f.companyId || undefined, rate: Number(f.rate), effectiveDate: f.effectiveDate, gaz: f.gaz.trim() || undefined, note: f.note.trim() || undefined });
    notify(rate ? 'Rate corrected' : `New rate saved from ${fmtDate(f.effectiveDate)}`);
    onClose();
  };
  const del = async () => {
    if (!rate || !(await confirmAction('Delete this rate from the list? Purchases already saved keep their own rate.'))) return;
    db.remove('rates', rate.id);
    onClose();
  };

  return (
    <Modal title={rate ? 'Correct a rate' : 'New rate'} onClose={onClose} width={620} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={rate ? del : undefined} />}>
      <div className="form">
        <Field label="Item" wide>
          <ItemPicker items={db.items} categories={db.categories} stock={stock} value={f.itemId} onChange={(v) => { const cid = f.companyId || db.items.find((i) => i.id === v)?.companyId || ''; setF({ ...f, itemId: v, companyId: cid, gaz: gazFor(v, cid) }); }} />
        </Field>
        <Field label="Company">
          <Select value={f.companyId} onChange={(v) => setF({ ...f, companyId: v, gaz: gazFor(f.itemId, v) })} placeholder="Any company" options={sortedCompanies(db.companies).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Rate from (date)">
          <input className="input" type="date" value={f.effectiveDate} onChange={(e) => setF({ ...f, effectiveDate: e.target.value })} />
        </Field>
        <Field label="Rate (Rs)">
          <NumInput value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />
        </Field>
        <Field label="GAZ (optional)">
          <input className="input" value={f.gaz} onChange={(e) => setF({ ...f, gaz: e.target.value })} />
        </Field>
        <Field label="Notes" wide>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
      {item && (
        <div style={{ marginTop: 14 }}>
          <div className="field-label" style={{ marginBottom: 6 }}>Earlier rates — {itemLabel(item, cats)} · {db.companies.find((c) => c.id === f.companyId)?.name ?? 'any company'}</div>
          {history.length === 0 ? (
            <p className="muted small">No rates yet.</p>
          ) : (
            <div className="rate-hist">
              {history.map((r) => (
                <span key={r.id} className={r.id === rate?.id ? 'cur' : ''}>{fmtDate(r.effectiveDate)}: <b>{money(r.rate)}</b></span>
              ))}
            </div>
          )}
        </div>
      )}
      <p className="hint-line">{rate ? 'Correcting changes this rate-list row only. Purchases already saved keep the rate they were saved with.' : 'When the rate changes, add a new rate with the new date — the old rate stays in the history.'}</p>
    </Modal>
  );
}

/* ======================= Item ======================= */
export function ItemForm({ item, categoryId, onClose }: { item?: Item; categoryId?: string; onClose: () => void }) {
  const { db, stock } = useLookups();
  const cats = [...db.categories].sort((a, b) => a.sort - b.sort);
  const [f, setF] = useState<Record<string, string | number | boolean | ''>>({
    categoryId: item?.categoryId ?? categoryId ?? cats[0]?.id ?? '',
    group: item?.group ?? '',
    name: item?.name ?? '',
    size: item?.size ?? '',
    type: item?.type ?? '',
    code: item?.code ?? '',
    description: item?.description ?? '',
    gaz: item?.gaz ?? '',
    unit: item?.unit ?? '',
    companyId: item?.companyId ?? '',
    openingQty: item?.openingQty ?? '',
    openingRate: item?.openingRate ?? '',
    minQty: item?.minQty ?? '',
    notes: item?.notes ?? '',
    active: item?.active ?? true,
  });
  const cat: Category | undefined = db.categories.find((c) => c.id === f.categoryId);
  const fields: FieldKey[] = cat?.fields?.length ? cat.fields : ['name'];
  const set = (k: string, v: string | number | boolean | '') => setF((x) => ({ ...x, [k]: v }));
  const str = (k: string) => String(f[k] ?? '').trim();

  const save = () => {
    if (!cat) return notify('Please choose a category', 'error');
    const ident = fields.filter((x) => x !== 'gaz');
    if (!ident.some((k) => str(k))) return notify(`Please fill at least one of: ${ident.map((k) => FIELD_LABELS[k]).join(', ')}`, 'error');
    const dup = db.items.find((i) => i.id !== item?.id && i.categoryId === cat.id && ident.every((k) => same(String((i as unknown as Record<string, unknown>)[k] ?? ''), str(k))));
    if (dup) return notify('This item already exists in this category.', 'error');
    const rec: Item = {
      id: item?.id ?? uid(),
      categoryId: cat.id,
      active: Boolean(f.active),
      openingQty: Number(f.openingQty) || 0,
      openingRate: f.openingRate === '' ? undefined : Number(f.openingRate),
      minQty: f.minQty === '' ? undefined : Number(f.minQty),
      unit: str('unit') || cat.unit || undefined,
      companyId: str('companyId') || undefined,
      notes: str('notes') || undefined,
    };
    for (const k of ALL_FIELDS) {
      const v = str(k);
      if (fields.includes(k) && v) (rec as unknown as Record<string, string>)[k] = v;
    }
    if (item && rec.openingQty !== item.openingQty && stockAfter({ items: [rec], moves: db.moves, exchange: db.exchange }, rec.id) < 0) return notify('With this opening stock the current balance would be below zero.', 'error');
    db.save('items', rec);
    notify(item ? 'Item saved' : 'Item added');
    onClose();
  };
  const del = async () => {
    if (!item) return;
    if (db.moves.some((m) => m.itemId === item.id) || db.exchange.some((e) => e.itemId === item.id)) return notify('This item has stock or floor exchange entries, so it cannot be deleted. Untick “In use” to hide it instead.', 'error');
    if (await confirmAction('Delete this item (and its rate-list rows)?')) {
      db.deleteItem(item.id);
      onClose();
    }
  };

  return (
    <Modal title={item ? 'Edit item' : 'Add item'} onClose={onClose} width={620} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={item ? del : undefined} />}>
      <div className="form">
        <Field label="Category">
          <Select value={String(f.categoryId)} onChange={(v) => set('categoryId', v)} options={cats.map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <div />
        {fields.map((k) =>
          k === 'group' ? (
            <Field key={k} label="Group">
              <input className="input" list="item-groups" value={String(f.group)} onChange={(e) => set('group', e.target.value)} placeholder={cat?.groups[0] ?? ''} />
              <datalist id="item-groups">{cat?.groups.map((g) => <option key={g} value={g} />)}</datalist>
            </Field>
          ) : (
            <Field key={k} label={FIELD_LABELS[k]}>
              <input className="input" value={String(f[k])} onChange={(e) => set(k, e.target.value)} />
            </Field>
          ),
        )}
        {fields.length % 2 === 1 && <div />}
        <Field label="Unit">
          <input className="input" list="units" value={String(f.unit)} onChange={(e) => set('unit', e.target.value)} placeholder={cat?.unit ?? 'optional'} />
          <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
        </Field>
        <Field label="Usual company">
          <Select value={String(f.companyId)} onChange={(v) => set('companyId', v)} placeholder="—" options={sortedCompanies(db.companies).map((c) => ({ value: c.id, label: c.name }))} />
        </Field>
        <Field label="Opening stock" hint={item ? `Stock in hand when the item was set up. Now in stock: ${num(stock.get(item.id) || 0, 2)}` : 'Stock already in hand today'}>
          <NumInput value={f.openingQty as number | ''} onChange={(v) => set('openingQty', v)} />
        </Field>
        <Field label="Opening rate (Rs)" hint="Rate of that opening stock (for stock value)">
          <NumInput value={f.openingRate as number | ''} onChange={(v) => set('openingRate', v)} />
        </Field>
        <Field label="Low stock alert at" hint="Shows “Low” when stock reaches this">
          <NumInput value={f.minQty as number | ''} onChange={(v) => set('minQty', v)} />
        </Field>
        <Field label="Notes">
          <input className="input" value={String(f.notes)} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        {item && (
          <label className="row small" style={{ gridColumn: '1 / -1', cursor: 'pointer' }}>
            <input type="checkbox" checked={Boolean(f.active)} onChange={(e) => set('active', e.target.checked)} /> In use (untick to hide an old item without losing its history)
          </label>
        )}
      </div>
    </Modal>
  );
}

/* ======================= Company ======================= */
export function CompanyForm({ company, onClose }: { company?: Company; onClose: () => void }) {
  const db = useStore();
  const [f, setF] = useState({
    name: company?.name ?? '',
    phone: company?.phone ?? '',
    city: company?.city ?? '',
    notes: company?.notes ?? '',
    openingBalance: (company?.openingBalance ?? '') as number | '',
    openingDate: company?.openingDate ?? today(),
  });
  const save = () => {
    if (!f.name.trim()) return notify('Please enter the company name', 'error');
    if (db.companies.some((c) => c.id !== company?.id && same(c.name, f.name))) return notify('A company with this name already exists.', 'error');
    const ob = Number(f.openingBalance) || 0;
    db.save('companies', {
      id: company?.id ?? uid(),
      name: f.name.trim(),
      phone: f.phone.trim() || undefined,
      city: f.city.trim() || undefined,
      notes: f.notes.trim() || undefined,
      openingBalance: ob,
      openingDate: ob || company?.openingDate ? f.openingDate : undefined,
    });
    notify(company ? 'Company saved' : 'Company added');
    onClose();
  };
  const del = async () => {
    if (!company) return;
    if (db.moves.some((m) => m.companyId === company.id) || db.entries.some((e) => e.companyId === company.id)) return notify('This company has ledger entries, so it cannot be deleted.', 'error');
    if (await confirmAction(`Delete ${company.name}?`)) {
      db.remove('companies', company.id);
      // rate-list rows of this company become "any company" (same as the database does)
      for (const r of db.rates.filter((x) => x.companyId === company.id)) db.save('rates', { ...r, companyId: undefined });
      onClose();
    }
  };
  return (
    <Modal title={company ? 'Edit company' : 'Add company'} onClose={onClose} width={520} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={company ? del : undefined} />}>
      <div className="form">
        <Field label="Company name" wide>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. ARSHAD" />
        </Field>
        <Field label="Phone">
          <input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="City">
          <input className="input" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
        </Field>
        <Field label="Opening balance (Rs)" hint="Amount already payable from your old records (0 if none)">
          <NumInput value={f.openingBalance} onChange={(v) => setF({ ...f, openingBalance: v })} />
        </Field>
        <Field label="As on date">
          <input className="input" type="date" value={f.openingDate} onChange={(e) => setF({ ...f, openingDate: e.target.value })} />
        </Field>
        <Field label="Notes" wide>
          <input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/* ======================= Machines ======================= */
export function MachinesForm({ onClose }: { onClose: () => void }) {
  const db = useStore();
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    if (db.machines.some((m) => same(m.name, name))) return notify('This machine is already on the list', 'error');
    db.save('machines', { id: uid(), name: name.trim(), active: true });
    setName('');
  };
  return (
    <Modal title="Machines" onClose={onClose} width={480} footer={<><span className="spacer" /><button className="btn btn-primary" onClick={onClose}>Done</button></>}>
      <div className="stack" style={{ gap: 8 }}>
        {db.machines.map((m) => (
          <div key={m.id} className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" value={m.name} onChange={(e) => db.save('machines', { ...m, name: e.target.value })} aria-label="Machine name" style={{ opacity: m.active ? 1 : 0.55 }} />
            <label className="row small nowrap" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={m.active} onChange={(e) => db.save('machines', { ...m, active: e.target.checked })} /> In use
            </label>
          </div>
        ))}
        <div className="row" style={{ flexWrap: 'nowrap', marginTop: 8 }}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="New machine, e.g. 5TH" />
          <button className="btn" onClick={add}><Plus size={16} /> Add</button>
        </div>
      </div>
      <p className="hint-line">Machines are never deleted — untick “In use” to hide one. Its usage history stays.</p>
    </Modal>
  );
}
