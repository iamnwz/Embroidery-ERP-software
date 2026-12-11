// Forms of the exchange: one line of the khata (material sent / received, cash paid / received)
// and the partner's account itself.

import { useEffect, useMemo, useState } from 'react';
import { Field, FormButtons, Modal, NumInput, Select, Calc, confirmAction } from './ui';
import { ItemPicker } from './ItemPicker';
import { notify } from './ui/toast';
import { useStore } from '../store/store';
import { closedLock, exchangeDelta, itemLabel, byId, round2, stockAfter, stockByItem, valueRate } from '../store/selectors';
import { EXCHANGE_LABEL, balanceWords, exchangeValue, isMaterial, lastExchangeRate, partnerAccount, balanceEffect } from '../store/exchange';
import { PAYMENT_METHODS } from '../config';
import { money, num, today, uid } from '../lib/format';
import type { ExchangeKind, ExchangeEntry, ExchangePartner } from '../types';

const KINDS: ExchangeKind[] = ['SENT', 'RECEIVED', 'PAID', 'GOT'];
const KIND_HINT: Record<ExchangeKind, string> = {
  SENT: 'Material we gave to them. Our stock goes down; they owe us its value.',
  RECEIVED: 'Material they gave to us. Our stock goes up; we owe them its value.',
  PAID: 'Cash we gave them to settle up.',
  GOT: 'Cash they gave us to settle up.',
};

/** One line of the khata */
export function ExchangeForm({ entry, partnerId: startPartner, kind: startKind, onClose, onPartner }: { entry?: ExchangeEntry; partnerId: string; kind?: ExchangeKind; onClose: () => void; onPartner?: (id: string) => void }) {
  const db = useStore();
  const [partnerId, setPartnerId] = useState(entry?.partnerId ?? startPartner);
  const partner = db.partners.find((p) => p.id === partnerId);
  const choosable = db.partners.filter((p) => p.active || p.id === partnerId);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const stock = useMemo(() => stockByItem(db), [db]);
  const [kind, setKind] = useState<ExchangeKind>(entry?.kind ?? startKind ?? 'SENT');
  const [f, setF] = useState({
    date: entry?.date ?? today(),
    itemId: entry?.itemId ?? '',
    qty: (entry?.qty ?? '') as number | '',
    rate: (entry?.rate ?? '') as number | '',
    amount: (entry?.amount ?? '') as number | '',
    method: entry?.method ?? 'Cash',
    note: entry?.note ?? '',
  });
  const [saved, setSaved] = useState(0);
  const [pickerKey, setPickerKey] = useState(0);
  const material = isMaterial(kind);
  const item = db.items.find((i) => i.id === f.itemId);

  // the rate typed last time for this item, else the item's own latest rate — only as a starting point
  useEffect(() => {
    if (!material || !f.itemId || f.rate !== '' || entry) return;
    const last = partner ? lastExchangeRate(db, partner.id, f.itemId) : undefined;
    const it = db.items.find((i) => i.id === f.itemId);
    const r = last ?? (it ? valueRate(db, it).rate : 0);
    if (r) setF((x) => ({ ...x, rate: r }));
  }, [f.itemId]); // eslint-disable-line react-hooks/exhaustive-deps

  const draft: ExchangeEntry = {
    id: entry?.id ?? '',
    partnerId: partner?.id ?? partnerId,
    date: f.date,
    kind,
    ...(material
      ? { itemId: f.itemId, qty: Number(f.qty) || 0, rate: Number(f.rate) || 0 }
      : { amount: Number(f.amount) || 0, method: f.method || undefined }),
    note: f.note.trim() || undefined,
  };
  const value = exchangeValue(draft);
  const available = item ? stockAfter(db, item.id, undefined, entry?.id) : 0;
  const after = round2(available + exchangeDelta(draft));
  const accNow = partner ? partnerAccount(db, partner.id).balance - (entry ? balanceEffect(entry) : 0) : 0;
  const accAfter = round2(accNow + balanceEffect(draft));
  const balanceLine = (b: number) => (b ? `${balanceWords(b, partner)} ${money(Math.abs(b))}` : balanceWords(0, partner));

  const save = (next: boolean) => {
    if (!partner) return notify('Add a partner first', 'error');
    if (!f.date) return notify('Enter the date', 'error');
    if (material) {
      if (!f.itemId) return notify('Choose the item', 'error');
      if (!f.qty || f.qty <= 0) return notify('Enter the quantity', 'error');
      if (f.rate === '' || f.rate < 0) return notify('Type the rate for this entry', 'error');
      if (after < 0) return notify(`Only ${num(available, 2)} in stock — you cannot send more than that.`, 'error');
    } else if (!f.amount || f.amount <= 0) return notify('Enter the amount', 'error');
    // moving this line off an item must not leave that item below zero
    if (entry?.itemId && entry.itemId !== (material ? f.itemId : undefined) && stockAfter(db, entry.itemId, undefined, entry.id) < 0)
      return notify('The old item’s stock would go below zero (it was already used). Correct the later entries first.', 'error');
    const lock = closedLock(db, f.date, entry?.date);
    if (lock) return notify(lock, 'error');
    const rec: ExchangeEntry = { ...draft, id: entry?.id ?? uid() };
    db.save('exchange', rec);
    onPartner?.(rec.partnerId); // show the khata the line went into
    notify(material ? `${EXCHANGE_LABEL[kind]}: ${num(rec.qty ?? 0, 2)} ${item ? itemLabel(item, cats) : ''} = ${money(value)}` : `${EXCHANGE_LABEL[kind]}: ${money(value)}`);
    if (next && !entry) {
      setSaved((n) => n + 1);
      setF({ ...f, itemId: '', qty: '', rate: '', note: '' });
      setPickerKey((k) => k + 1);
    } else onClose();
  };

  const del = async () => {
    if (!entry) return;
    if (entry.itemId && stockAfter(db, entry.itemId, undefined, entry.id) < 0) return notify('Cannot delete: this material was already used — the stock would go below zero.', 'error');
    const lock = closedLock(db, entry.date);
    if (lock) return notify(lock, 'error');
    if (await confirmAction(`Delete this line (${EXCHANGE_LABEL[entry.kind]}, ${money(exchangeValue(entry))})?`)) {
      db.remove('exchange', entry.id);
      onClose();
    }
  };

  return (
    <Modal
      title={entry ? 'Edit exchange entry' : 'New exchange entry'}
      onClose={onClose}
      width={640}
      footer={
        <>
          {entry && <button className="btn btn-ghost text-danger" onClick={del}>Delete</button>}
          {saved > 0 && <span className="muted small">{saved} saved</span>}
          <span className="spacer" />
          <button className="btn" onClick={onClose}>{saved ? 'Done' : 'Cancel'}</button>
          {!entry && material && <button className="btn" onClick={() => save(true)}>Save &amp; add next</button>}
          <button className="btn btn-primary" onClick={() => save(false)}>Save</button>
        </>
      }
    >
      <div className="form">
        <Field label="Partner" wide>
          {choosable.length > 1 ? (
            <div className="chips fx-pchips">
              {choosable.map((p) => (
                <button type="button" key={p.id} className={`chip ${p.id === partnerId ? 'active' : ''}`} onClick={() => setPartnerId(p.id)}>
                  {p.name}
                </button>
              ))}
            </div>
          ) : (
            <strong style={{ lineHeight: '34px' }}>{partner?.name}</strong>
          )}
        </Field>
        <Field label="What happened?" wide>
          <div className="inout fx-kinds">
            {KINDS.map((k) => (
              <button type="button" key={k} className={kind === k ? (k === 'SENT' || k === 'PAID' ? 'on-out' : 'on-in') : ''} onClick={() => setKind(k)}>
                {EXCHANGE_LABEL[k]}
              </button>
            ))}
          </div>
        </Field>
        <p className="hint-line" style={{ gridColumn: '1 / -1', marginTop: -6 }}>{KIND_HINT[kind]}</p>
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Notes">
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="optional" />
        </Field>
        {material ? (
          <>
            <Field label="Item" wide>
              <ItemPicker key={pickerKey} items={db.items} categories={db.categories} stock={stock} value={f.itemId} onChange={(v) => setF({ ...f, itemId: v, rate: entry ? f.rate : '' })} autoFocus={!entry} />
            </Field>
            <Field label={`Quantity${item?.unit ? ` (${item.unit})` : ''}`}>
              <NumInput value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
            </Field>
            <Field label="Rate (Rs)" hint="Typed for this entry only">
              <NumInput value={f.rate} onChange={(v) => setF({ ...f, rate: v })} />
            </Field>
            {item && (
              <Calc
                items={[
                  ['Value', money(value)],
                  ['In stock now', num(available, 2)],
                  ['Stock after', num(after, 2), after < 0 ? 'text-danger' : 'text-green'],
                  [balanceWords(accAfter, partner), money(Math.abs(accAfter)), accAfter < 0 ? 'text-danger' : ''],
                ]}
              />
            )}
          </>
        ) : (
          <>
            <Field label="Amount (Rs)">
              <NumInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
            </Field>
            <Field label="Paid by">
              <Select value={f.method} onChange={(v) => setF({ ...f, method: v })} options={PAYMENT_METHODS} />
            </Field>
            <Calc items={[['Balance before', balanceLine(accNow)], ['After this', balanceLine(accAfter), accAfter < 0 ? 'text-danger' : accAfter > 0 ? '' : 'text-green']]} />
          </>
        )}
      </div>
      <p className="hint-line">Exchange is kept apart: it is not in Monthly Profit, expenses, company payables or customer billing. Material lines change stock only.</p>
    </Modal>
  );
}

/** A partner's account: name and the balance it started with */
export function PartnerForm({ partner, onClose, onSaved }: { partner?: ExchangePartner; onClose: () => void; onSaved?: (id: string) => void }) {
  const db = useStore();
  const [f, setF] = useState({
    name: partner?.name ?? '',
    opening: (partner ? Math.abs(partner.openingBalance) || '' : '') as number | '',
    side: (partner && partner.openingBalance < 0 ? 'we' : 'they') as 'they' | 'we',
    openingDate: partner?.openingDate ?? '',
    notes: partner?.notes ?? '',
    active: partner?.active ?? true,
  });
  const save = () => {
    if (!f.name.trim()) return notify('Enter the partner’s name', 'error');
    if (db.partners.some((p) => p.id !== partner?.id && p.name.trim().toLowerCase() === f.name.trim().toLowerCase())) return notify('That name is already used', 'error');
    const amount = Number(f.opening) || 0;
    const rec: ExchangePartner = {
      id: partner?.id ?? uid(),
      name: f.name.trim(),
      openingBalance: f.side === 'we' ? -amount : amount,
      openingDate: f.openingDate || undefined,
      notes: f.notes.trim() || undefined,
      active: f.active,
    };
    db.save('partners', rec);
    notify(partner ? 'Saved' : `${rec.name} added`);
    onSaved?.(rec.id);
    onClose();
  };
  const del = async () => {
    if (!partner) return;
    if (db.exchange.some((e) => e.partnerId === partner.id)) return notify('This account has entries. Untick “In use” to hide it instead.', 'error');
    if (await confirmAction(`Delete ${partner.name}?`)) {
      db.remove('partners', partner.id);
      onClose();
    }
  };
  return (
    <Modal title={partner ? `Edit ${partner.name}` : 'New exchange partner'} onClose={onClose} width={560} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={partner ? del : undefined} />}>
      <div className="form">
        <Field label="Name" wide>
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. UPPER FLOOR, RAZA EMBROIDERY" autoFocus={!partner} />
        </Field>
        <Field label="Balance when starting (Rs)" hint="Leave empty if nothing is owed either way">
          <NumInput value={f.opening} onChange={(v) => setF({ ...f, opening: v })} />
        </Field>
        <Field label="Who owed whom">
          <div className="inout">
            <button type="button" className={f.side === 'they' ? 'on-in' : ''} onClick={() => setF({ ...f, side: 'they' })}>They owed us</button>
            <button type="button" className={f.side === 'we' ? 'on-out' : ''} onClick={() => setF({ ...f, side: 'we' })}>We owed them</button>
          </div>
        </Field>
        <Field label="As on date">
          <input className="input" type="date" value={f.openingDate} onChange={(e) => setF({ ...f, openingDate: e.target.value })} />
        </Field>
        <Field label="Notes">
          <input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        {partner && (
          <label className="check">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> In use
          </label>
        )}
      </div>
    </Modal>
  );
}
