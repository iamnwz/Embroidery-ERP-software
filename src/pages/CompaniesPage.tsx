import { useMemo, useState } from 'react';
import { Plus, Wallet, Download } from 'lucide-react';
import { Chips, PageHeader, SearchBox, Sheet, type Col } from '../components/ui';
import { ExchangeView } from '../components/ExchangeView';
import { CompanyForm, EntryForm } from '../components/forms';
import { CompanyLedger } from '../components/StockViews';
import { useStore } from '../store/store';
import { companyAccounts } from '../store/selectors';
import { fmtShort, matches, money, num, today } from '../lib/format';
import { downloadCSV } from '../lib/files';
import { useLinkParams } from '../lib/useParams';
import type { Company } from '../types';

export default function CompaniesPage() {
  const db = useStore();
  const [q, setQ] = useState('');
  const [ledger, setLedger] = useState<string | null>(null);
  const [form, setForm] = useState<'new' | 'pay' | null>(null);
  const [tab, setTab] = useState<'suppliers' | 'exchange'>('suppliers');
  useLinkParams(['open', 'tab'], (p) => {
    if (p.get('open')) setLedger(p.get('open'));
    if (p.get('tab') === 'exchange') setTab('exchange');
  });
  const acc = useMemo(() => companyAccounts(db), [db]);
  const a = (c: Company) => acc.get(c.id)!;
  const lastIn = (c: Company) => db.moves.filter((m) => m.kind === 'IN' && m.companyId === c.id).reduce((d, m) => (m.date > d ? m.date : d), '');
  const lastPay = (c: Company) => db.entries.filter((e) => e.kind === 'PAYMENT' && e.companyId === c.id).reduce((d, e) => (e.date > d ? e.date : d), '');

  const rows = db.companies.filter((c) => matches(q, c.name, c.city, c.phone)).sort((x, y) => a(y).balance - a(x).balance || x.name.localeCompare(y.name));
  const cols: Col<Company>[] = [
    { label: 'Company', cell: (c) => <span className="strong">{c.name}</span> },
    { label: 'Opening', num: true, cell: (c) => (a(c).opening ? num(a(c).opening) : <span className="muted">—</span>), total: (l) => num(l.reduce((s, c) => s + a(c).opening, 0)) },
    { label: 'Purchases', num: true, cell: (c) => num(a(c).purchases + a(c).adjustCredit), total: (l) => num(l.reduce((s, c) => s + a(c).purchases + a(c).adjustCredit, 0)) },
    { label: 'Payments', num: true, cell: (c) => num(a(c).payments), total: (l) => num(l.reduce((s, c) => s + a(c).payments, 0)) },
    { label: 'Returns / other', num: true, cell: (c) => (a(c).returns + a(c).adjustDebit ? num(a(c).returns + a(c).adjustDebit) : <span className="muted">—</span>) },
    { label: 'Payable', num: true, cell: (c) => <span className={a(c).balance > 0 ? 'text-danger strong' : 'strong'}>{num(a(c).balance)}</span>, total: (l) => num(l.reduce((s, c) => s + a(c).balance, 0)) },
    { label: 'Last purchase', cell: (c) => <span className="muted nowrap">{lastIn(c) ? fmtShort(lastIn(c)) : '—'}</span> },
    { label: 'Last payment', cell: (c) => <span className="muted nowrap">{lastPay(c) ? fmtShort(lastPay(c)) : '—'}</span> },
  ];

  const exportCSV = () =>
    downloadCSV(`company-balances-${today()}.csv`, ['Company', 'Opening', 'Purchases', 'Payments', 'Returns / other debit', 'Payable'], rows.map((c) => [c.name, a(c).opening, a(c).purchases + a(c).adjustCredit, a(c).payments, a(c).returns + a(c).adjustDebit, a(c).balance]));

  return (
    <>
      <PageHeader
        title="Companies"
        actions={
          tab === 'suppliers' ? (
            <>
              <button className="btn" onClick={exportCSV}><Download size={16} /> Excel</button>
              <button className="btn" onClick={() => setForm('new')}><Plus size={16} /> Add company</button>
              <button className="btn btn-primary" onClick={() => setForm('pay')}><Wallet size={16} /> Record payment</button>
            </>
          ) : undefined
        }
      />
      <div className="toolbar">
        <Chips options={[{ id: 'suppliers' as const, label: 'Suppliers' }, { id: 'exchange' as const, label: 'Floor exchange' }]} value={tab} onChange={setTab} />
      </div>
      {tab === 'exchange' ? (
        <ExchangeView />
      ) : (
        <>
      <p className="page-intro" style={{ marginTop: 0 }}>Each company has its own account. Purchases (Stock IN) are added automatically; payments reduce the balance. Click a company to open its ledger.</p>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search company…" />
        <span className="summary">
          Total payable: <b>{money(rows.reduce((s, c) => s + Math.max(0, a(c).balance), 0))}</b>
          {rows.some((c) => a(c).balance < 0) && (
            <>
              {' '}· Paid in advance: <b className="text-green">{money(rows.reduce((s, c) => s - Math.min(0, a(c).balance), 0))}</b>
            </>
          )}
        </span>
      </div>
      <Sheet cols={cols} rows={rows} onRowClick={(c) => setLedger(c.id)} empty="No companies yet — click “Add company”." />
        </>
      )}
      {ledger && <CompanyLedger companyId={ledger} onClose={() => setLedger(null)} />}
      {form === 'new' && <CompanyForm onClose={() => setForm(null)} />}
      {form === 'pay' && <EntryForm onClose={() => setForm(null)} />}
    </>
  );
}
