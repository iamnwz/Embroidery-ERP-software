import { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Banknote, Download, Pencil, Plus } from 'lucide-react';
import { Chips, Sheet, inPeriod, type Col, type Period } from './ui';
import { ExchangeForm, PartnerForm } from './exchangeForms';
import { useStore } from '../store/store';
import { byId, itemLabel } from '../store/selectors';
import { EXCHANGE_SHORT, balanceWords, isMaterial, partnerAccount, partnerKhata } from '../store/exchange';
import { fmtShort, money, num } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { ExchangeKind, ExchangeEntry } from '../types';

type Show = 'all' | 'material' | 'cash';
interface Row {
  id: string;
  date: string;
  label: string;
  kind?: ExchangeKind;
  item: string;
  qty?: number;
  unit?: string;
  rate?: number;
  gave: number; // + : material sent / cash paid
  got: number; // − : material received / cash got
  balance: number;
  note?: string;
  entry?: ExchangeEntry;
}

/** Material lent to / borrowed from partners (another floor, a relative's unit, a friendly company),
 *  and cash settled — one khata per partner, outside profit. Shown as the "Exchange" tab of Companies. */
export function ExchangeView() {
  const db = useStore();
  const [showHidden, setShowHidden] = useState(false);
  const hiddenCount = db.partners.filter((p) => !p.active).length;
  const partners = db.partners.filter((p) => p.active || showHidden);
  const [pick, setPick] = useState<string>('');
  const balances = useMemo(() => new Map(db.partners.map((p) => [p.id, partnerAccount(db, p.id).balance])), [db]);
  const owedToUs = [...balances.values()].reduce((s, b) => s + Math.max(0, b), 0);
  const weOwe = [...balances.values()].reduce((s, b) => s - Math.min(0, b), 0);
  const partner = partners.find((p) => p.id === pick) ?? partners[0];
  const [period, setPeriod] = useState<Period>('all');
  const [show, setShow] = useState<Show>('all');
  const [form, setForm] = useState<{ entry?: ExchangeEntry; kind?: ExchangeKind } | null>(null);
  const [pform, setPform] = useState<'new' | 'edit' | null>(null);

  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const items = useMemo(() => byId(db.items), [db.items]);
  const acc = partner ? partnerAccount(db, partner.id) : null;
  const khata = useMemo(() => (partner ? partnerKhata(db, partner.id) : []), [db, partner]);

  const rows = useMemo<Row[]>(() => {
    if (!partner) return [];
    const toRow = (k: (typeof khata)[number]): Row => {
      const e = k.entry;
      const it = e.itemId ? items.get(e.itemId) : undefined;
      return {
        id: e.id,
        date: e.date,
        label: EXCHANGE_SHORT[e.kind],
        kind: e.kind,
        item: isMaterial(e.kind) ? (it ? itemLabel(it, cats) : '?') : (e.method ?? ''),
        qty: e.qty,
        unit: it?.unit,
        rate: e.rate,
        gave: k.effect > 0 ? k.value : 0,
        got: k.effect < 0 ? k.value : 0,
        balance: k.balance,
        note: e.note,
        entry: e,
      };
    };
    const fits = (e: ExchangeEntry) => inPeriod(e.date, period) && (show === 'all' || (show === 'material') === isMaterial(e.kind));
    const visible = khata.filter((k) => fits(k.entry));
    // balance before the first line shown (opening, or brought forward when filtered by period)
    const firstShown = visible[0] ? khata.indexOf(visible[0]) : khata.length;
    const before = firstShown > 0 ? khata[firstShown - 1].balance : partner.openingBalance || 0;
    const start: Row[] = before || period !== 'all'
      ? [{ id: 'open', date: period === 'all' ? partner.openingDate ?? '' : '', label: period === 'all' ? 'Opening balance' : 'Brought forward', item: '', gave: 0, got: 0, balance: before }]
      : [];
    return [...start, ...visible.map(toRow)];
  }, [khata, period, show, partner, items, cats]);

  const balCell = (b: number) => (
    <span className={`nowrap strong ${b < 0 ? 'text-danger' : b > 0 ? 'text-green' : ''}`}>
      {num(Math.abs(b))}
      <span className="muted small"> {b > 0 ? 'they owe' : b < 0 ? 'we owe' : ''}</span>
    </span>
  );
  const cols: Col<Row>[] = [
    { label: 'Date', cell: (r) => <span className="nowrap">{r.date ? fmtShort(r.date) : '—'}</span> },
    { label: 'Entry', primary: true, cell: (r) => (r.kind ? <span className={`fx-kind ${r.kind.toLowerCase()}`}>{r.label}</span> : <span className="muted">{r.label}</span>) },
    { label: 'Item / paid by', cell: (r) => <span className={r.kind && isMaterial(r.kind) ? 'strong' : 'muted'}>{r.item}</span> },
    { label: 'Qty', num: true, cell: (r) => (r.qty !== undefined ? `${num(r.qty, 2)}${r.unit ? ` ${r.unit}` : ''}` : '') },
    { label: 'Rate', num: true, phoneHide: true, cell: (r) => (r.rate !== undefined ? num(r.rate, 2) : '') },
    { label: 'We gave (Rs)', num: true, cell: (r) => (r.gave ? num(r.gave) : ''), total: (l) => num(l.reduce((s, r) => s + r.gave, 0)) },
    { label: 'We got (Rs)', num: true, cell: (r) => (r.got ? num(r.got) : ''), total: (l) => num(l.reduce((s, r) => s + r.got, 0)) },
    { label: 'Balance', num: true, cell: (r) => balCell(r.balance) },
    { label: 'Notes', phoneHide: true, cell: (r) => <span className="muted">{r.note}</span> },
  ];

  const exportCSV = () =>
    partner &&
    downloadCSV(
      `exchange-${partner.name.replace(/\W+/g, '-').toLowerCase()}.csv`,
      ['Date', 'Entry', 'Item / paid by', 'Qty', 'Unit', 'Rate', 'We gave (Rs)', 'We got (Rs)', 'Balance (+ they owe us, − we owe them)', 'Notes'],
      rows.map((r) => [r.date, r.label, r.item, r.qty ?? '', r.unit ?? '', r.rate ?? '', r.gave || '', r.got || '', r.balance, r.note ?? '']),
    );

  const add = (kind: ExchangeKind) => (partner ? setForm({ kind }) : setPform('new'));

  return (
    <>
      <div className="toolbar fx-actions">
        <button className="btn" onClick={() => add('SENT')}><ArrowUpFromLine size={16} /> Send material</button>
        <button className="btn" onClick={() => add('RECEIVED')}><ArrowDownToLine size={16} /> Receive material</button>
        <button className="btn" onClick={() => add('PAID')}><Banknote size={16} /> Cash settle</button>
      </div>
      <p className="pf-note" style={{ margin: '0 0 14px' }}>Material lent to and borrowed from partners — another floor, a relative’s unit or a friendly company — and cash settled with them. It changes stock only — it is not in Monthly Profit, expenses, company payables or customer billing.</p>

      {!partner ? (
        <div className="fx-empty">
          <h3>Who do you exchange material with?</h3>
          <p className="muted">Add each partner once — for example UPPER FLOOR or RAZA EMBROIDERY — with anything already owed either way. Then log material sent, received and cash settled with them here.</p>
          <button className="btn btn-primary" onClick={() => setPform('new')}><Plus size={16} /> Add partner</button>
        </div>
      ) : (
        <>
          <div className="fx-partners-head">
            <span className="field-label">Partners</span>
            {partners.length > 1 && (
              <span className="muted small">
                They owe us <b className="text-green">{money(owedToUs)}</b> · We owe <b className="text-danger">{money(weOwe)}</b>
              </span>
            )}
            <span className="spacer" />
            {hiddenCount > 0 && (
              <label className="check small">
                <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Show not in use ({hiddenCount})
              </label>
            )}
          </div>
          <div className="fx-partners" role="tablist" aria-label="Exchange partners">
            {partners.map((p) => {
              const b = balances.get(p.id) ?? 0;
              return (
                <button key={p.id} type="button" role="tab" aria-selected={p.id === partner.id} className={`fx-pcard ${p.id === partner.id ? 'on' : ''} ${p.active ? '' : 'off'}`} onClick={() => setPick(p.id)}>
                  <span className="fx-pname">{p.name}</span>
                  <span className={`fx-pbal ${b > 0 ? 'text-green' : b < 0 ? 'text-danger' : 'muted'}`}>{b > 0 ? `Owes us ${money(b)}` : b < 0 ? `We owe ${money(-b)}` : 'Settled'}</span>
                </button>
              );
            })}
            <button type="button" className="fx-pcard fx-padd" onClick={() => setPform('new')}>
              <Plus size={16} /> Add partner
            </button>
          </div>
          <div className="toolbar" style={{ marginBottom: 10 }}>
            <strong className="fx-name">{partner.name}</strong>
            {!partner.active && <span className="muted small">(not in use)</span>}
            <button className="btn btn-ghost" onClick={() => setPform('edit')}><Pencil size={14} /> Edit partner</button>
          </div>

          {acc && (
            <div className={`fx-hero ${acc.balance > 0 ? 'owed' : acc.balance < 0 ? 'owe' : 'even'}`}>
              <div className="fx-net">
                <span>Net balance</span>
                <strong>{money(Math.abs(acc.balance))}</strong>
                <b>{balanceWords(acc.balance, partner)}</b>
              </div>
              <div className="fx-parts">
                <div><span>Material sent</span><strong>{money(acc.sent)}</strong></div>
                <div><span>Material received</span><strong>{money(acc.received)}</strong></div>
                <div><span>Cash we paid</span><strong>{money(acc.paid)}</strong></div>
                <div><span>Cash we got</span><strong>{money(acc.got)}</strong></div>
                {acc.opening !== 0 && <div><span>{acc.opening > 0 ? 'They owed us at start' : 'We owed them at start'}</span><strong>{money(Math.abs(acc.opening))}</strong></div>}
              </div>
            </div>
          )}

          <div className="toolbar">
            <Chips options={[{ id: 'all' as Period, label: 'All time' }, { id: 'month' as Period, label: 'This month' }, { id: 'last' as Period, label: 'Last month' }]} value={period} onChange={setPeriod} />
            <Chips options={[{ id: 'all' as Show, label: 'Everything' }, { id: 'material' as Show, label: 'Material' }, { id: 'cash' as Show, label: 'Cash' }]} value={show} onChange={setShow} />
            <span className="spacer" />
            <button className="btn btn-ghost" onClick={exportCSV}><Download size={16} /> Excel</button>
          </div>
          <Sheet cols={cols} rows={rows} onRowClick={(r) => r.entry && setForm({ entry: r.entry })} numbered={false} rowClass={(r) => (r.kind ? `fx-row-${r.kind.toLowerCase()}` : 'row-done')} empty="Nothing yet — use Send material, Receive material or Cash settle." />
          <p className="pf-note">Balance: <b className="text-green">they owe</b> = {partner.name} owes us · <b className="text-danger">we owe</b> = we owe them. Click a line to correct it. The rate is typed on each entry and does not change the purchase rates of your stock.</p>
        </>
      )}

      {form && partner && <ExchangeForm entry={form.entry} kind={form.kind} partnerId={partner.id} onClose={() => setForm(null)} onPartner={setPick} />}
      {pform && <PartnerForm partner={pform === 'edit' ? partner : undefined} onClose={() => setPform(null)} onSaved={setPick} />}
    </>
  );
}
