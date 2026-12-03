import { useMemo, useState } from 'react';
import { Plus, Download } from 'lucide-react';
import { Modal, PageHeader, SearchBox, Select, Sheet, type Col } from '../components/ui';
import { RateForm } from '../components/forms';
import { useStore } from '../store/store';
import { byId, itemSearchText, itemTitle, rateLines, type RateLine } from '../store/selectors';
import { fmtDate, fmtShort, matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import type { Rate } from '../types';

type Row = RateLine & { id: string };

/** Rate list like the AL HABIB sheet: one line per item + company showing the CURRENT rate.
 *  Older rates are kept and shown when the line is clicked. */
export default function RatesPage() {
  const db = useStore();
  const [q, setQ] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [open, setOpen] = useState<string | null>(null); // key of the line whose history is open
  const [form, setForm] = useState<{ rate?: Rate; itemId?: string; companyId?: string } | null>(null);
  const items = useMemo(() => byId(db.items), [db.items]);
  const cats = useMemo(() => byId(db.categories), [db.categories]);
  const companies = useMemo(() => byId(db.companies), [db.companies]);
  const day = today();
  const lines = useMemo(() => rateLines(db, day).map((l): Row => ({ ...l, id: l.key })), [db, day]);

  const catName = (l: RateLine) => cats.get(items.get(l.itemId)?.categoryId ?? '')?.name ?? '';
  const desc = (l: RateLine) => {
    const it = items.get(l.itemId);
    return it ? `${it.group ? `${it.group} · ` : ''}${itemTitle(it, cats.get(it.categoryId))}` : '?';
  };
  const cname = (l: RateLine) => (l.companyId ? companies.get(l.companyId)?.name ?? '?' : 'Any company');

  const rows = lines
    .filter((l) => !companyFilter || l.companyId === companyFilter)
    .filter((l) => {
      const it = items.get(l.itemId);
      return matches(q, it ? itemSearchText(it, cats) : '', l.companyId ? companies.get(l.companyId)?.name : 'any');
    })
    .sort((a, b) => {
      const ia = items.get(a.itemId), ib = items.get(b.itemId);
      return (cats.get(ia?.categoryId ?? '')?.sort ?? 99) - (cats.get(ib?.categoryId ?? '')?.sort ?? 99) || desc(a).localeCompare(desc(b), undefined, { numeric: true }) || cname(a).localeCompare(cname(b));
    });

  const cols: Col<Row>[] = [
    { label: 'Item', cell: (l) => <span className="muted">{catName(l)}</span> },
    { label: 'Description', primary: true, cell: (l) => <span className="strong">{desc(l)}</span> },
    { label: 'Company', cell: (l) => (l.companyId ? cname(l) : <span className="muted">Any</span>) },
    { label: 'GAZ', cell: (l) => l.current.gaz ?? '' },
    { label: 'Current rate', num: true, cell: (l) => <span className="strong text-green">{num(l.current.rate, 2)}</span> },
    {
      label: 'Since',
      cell: (l) => (
        <span className="nowrap">
          {fmtShort(l.current.effectiveDate)}
          {l.next && <span className="muted small"> · {num(l.next.rate, 2)} from {fmtShort(l.next.effectiveDate)}</span>}
        </span>
      ),
    },
  ];

  const exportCSV = () =>
    downloadCSV(
      `rate-list-${day}.csv`,
      ['Item', 'Description', 'Company', 'GAZ', 'Current rate', 'Since'],
      rows.map((l) => [catName(l), desc(l), cname(l), l.current.gaz ?? '', l.current.rate, l.current.effectiveDate]),
    );

  const openLine = open ? lines.find((l) => l.key === open) : undefined;

  return (
    <>
      <PageHeader
        title="Rate List"
        actions={
          <>
            <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
            <button className="btn btn-primary" onClick={() => setForm({})}><Plus size={16} /> New rate</button>
          </>
        }
      />
      <p className="page-intro">Current rate for each item and company. Stock IN fills it in automatically (it can still be changed to the bill rate). Click a line to see its earlier rates or enter a new one.</p>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search: 357, 5mm cup, zari 1507…" />
        <div style={{ width: 180 }}>
          <Select value={companyFilter} onChange={setCompanyFilter} placeholder="All companies" options={[...db.companies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: c.name }))} />
        </div>
        <span className="summary">{rows.length} rates</span>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={(l) => setOpen(l.key)} empty={q || companyFilter ? 'No rate matches this search.' : 'No rates yet — click “New rate”.'} />
      {openLine && (
        <Modal
          title={`${catName(openLine)} ${desc(openLine)} — ${cname(openLine)}`}
          onClose={() => setOpen(null)}
          width={520}
          footer={
            <>
              <span className="spacer" />
              <button className="btn" onClick={() => setOpen(null)}>Close</button>
              <button className="btn btn-primary" onClick={() => setForm({ itemId: openLine.itemId, companyId: openLine.companyId })}><Plus size={15} /> New rate</button>
            </>
          }
        >
          <div className="calc" style={{ marginBottom: 12 }}>
            <div><span>Current rate</span><strong className="text-green">{money(openLine.current.rate)}</strong></div>
            <div><span>Since</span><strong>{fmtDate(openLine.current.effectiveDate)}</strong></div>
            {openLine.next && <div><span>Next rate</span><strong>{money(openLine.next.rate)} from {fmtShort(openLine.next.effectiveDate)}</strong></div>}
          </div>
          <Sheet
            cols={[
              { label: 'Date', cell: (r) => <span className="nowrap">{fmtDate(r.effectiveDate)}</span> },
              { label: 'Rate', num: true, cell: (r) => <span className={r.id === openLine.current.id ? 'strong text-green' : ''}>{num(r.rate, 2)}</span> },
              { label: 'GAZ', cell: (r) => r.gaz ?? '' },
              { label: 'Note', cell: (r) => <span className="muted">{r.id === openLine.current.id ? 'current' : r.id === openLine.next?.id ? 'upcoming' : ''}{r.note ? `${r.id === openLine.current.id || r.id === openLine.next?.id ? ' · ' : ''}${r.note}` : ''}</span> },
            ]}
            rows={[...openLine.history].reverse()}
            onRowClick={(r) => setForm({ rate: r })}
          />
          <p className="hint-line">Rate changed? Click “New rate” — the old rate stays here and purchases already saved keep their own rate. Click a line only to correct a typing mistake.</p>
        </Modal>
      )}
      {form && <RateForm rate={form.rate} itemId={form.itemId} companyId={form.companyId} onClose={() => setForm(null)} />}
    </>
  );
}
