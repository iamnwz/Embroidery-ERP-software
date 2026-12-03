import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { MonthPick, PageHeader, Sheet } from '../components/ui';
import { CountUp } from '../components/ui/motion';
import { useStore } from '../store/store';
import { addMonths, currentMonth, fmtMonth, money, num } from '../lib/format';
import { companyAccounts, customerAccounts, monthProfit } from '../store/selectors';

/** Owner's monthly picture: billing − costs = net profit, plus what is owed today.
 *  Kept on its own page so it can later be hidden from staff logins. */
export default function ProfitPage() {
  const db = useStore();
  const nav = useNavigate();
  const [month, setMonth] = useState(currentMonth());
  const p = useMemo(() => monthProfit(db, month), [db, month]);

  const receivable = [...customerAccounts(db).values()].reduce((s, a) => s + Math.max(0, a.balance), 0);
  const payable = [...companyAccounts(db).values()].reduce((s, a) => s + Math.max(0, a.balance), 0);

  type Trend = { id: string; billing: number; costs: number; profit: number };
  const trend: Trend[] = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => addMonths(currentMonth(), -i)).map((id) => {
        const x = monthProfit(db, id);
        return { id, billing: x.billing, costs: x.costs, profit: x.profit };
      }).filter((t, i) => i === 0 || t.billing || t.costs), // skip empty months before the software was used
    [db],
  );

  const lineLink: Record<string, string> = { materials: `/expenses?month=${month}&machine=all`, expenses: `/expenses?month=${month}`, salaries: `/employees?tab=payroll&month=${month}` };
  const loss = p.profit < 0;
  const margin = p.billing > 0 ? Math.round((p.profit / p.billing) * 100) : null;

  return (
    <>
      <PageHeader title="Monthly Profit" actions={<MonthPick month={month} onChange={setMonth} />} />

      <div className="pf">
        <section className="pf-statement" aria-label={`Profit for ${fmtMonth(month)}`}>
          <button type="button" className="pf-row" onClick={() => nav('/orders')}>
            <span className="pf-label">Total billing<small>{p.orders} order{p.orders === 1 ? '' : 's'} dated in {fmtMonth(month)}</small></span>
            <span className="pf-amt"><CountUp value={p.billing} format={money} /></span>
            <ChevronRight size={16} className="xp-chev" />
          </button>

          <div className="pf-group">Costs</div>
          {p.lines.map((l) => (
            <button type="button" key={l.key} className="pf-row pf-indent" onClick={() => nav(lineLink[l.key])}>
              <span className="pf-label">{l.label}</span>
              <span className="pf-amt">{money(l.amount)}</span>
              <ChevronRight size={16} className="xp-chev" />
            </button>
          ))}
          <div className="pf-row pf-sum">
            <span className="pf-label">Total costs</span>
            <span className="pf-amt"><CountUp value={p.costs} format={money} /></span>
            <span />
          </div>

          <div className={`pf-row pf-net ${loss ? 'loss' : 'gain'}`}>
            <span className="pf-label">{loss ? 'Net loss' : 'Net profit'}<small>billing − costs{margin !== null ? ` · ${margin}% of billing` : ''}</small></span>
            <span className="pf-amt"><CountUp value={p.profit} format={money} /></span>
            <span />
          </div>
          {p.unpriced > 0 && <p className="xp-warn">{p.unpriced} Stock OUT entr{p.unpriced === 1 ? 'y has' : 'ies have'} no rate, so that cost is missing. Add a rate for those items.</p>}
        </section>

        <section className="pf-side">
          <h2>Accounts today</h2>
          <button type="button" className="pf-row" onClick={() => nav('/customers')}>
            <span className="pf-label">To receive from customers</span>
            <span className="pf-amt">{money(receivable)}</span>
            <ChevronRight size={16} className="xp-chev" />
          </button>
          <button type="button" className="pf-row" onClick={() => nav('/companies')}>
            <span className="pf-label">Payable to companies</span>
            <span className="pf-amt">{money(payable)}</span>
            <ChevronRight size={16} className="xp-chev" />
          </button>
          <div className="pf-row pf-sum">
            <span className="pf-label">{receivable >= payable ? 'More to receive than to pay' : 'More to pay than to receive'}</span>
            <span className="pf-amt">{money(Math.abs(receivable - payable))}</span>
            <span />
          </div>
          <p className="pf-note">Current balances, whichever month is selected.</p>
        </section>
      </div>

      <section className="pf-trend">
        <h2>Last 6 months</h2>
        <Sheet
          numbered={false}
          rows={trend}
          onRowClick={(t) => setMonth(t.id)}
          rowClass={(t) => (t.id === month ? 'selected' : '')}
          cols={[
            { label: 'Month', cell: (t: Trend) => <span className="strong">{fmtMonth(t.id)}</span> },
            { label: 'Billing', num: true, cell: (t: Trend) => num(t.billing) },
            { label: 'Costs', num: true, cell: (t: Trend) => num(t.costs) },
            { label: 'Profit / loss', num: true, cell: (t: Trend) => <span className={`strong ${t.profit < 0 ? 'text-danger' : t.profit > 0 ? 'text-green' : 'muted'}`}>{num(t.profit)}</span> },
          ]}
        />
      </section>

      <p className="pf-note">
        Billing counts customer orders on their order date (cancelled orders left out). Costs are machine material &amp; parts used, daily expenses and the month’s gross staff salaries (advances are not a cost — they are part of the salary). Payments to companies are not a cost here — material is counted when it is used.
      </p>
    </>
  );
}
