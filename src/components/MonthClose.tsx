import { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarCheck2, Check, Download, FileSpreadsheet, ShieldAlert, TriangleAlert } from 'lucide-react';
import { Modal } from './ui';
import { notify } from './ui/toast';
import { getDB, useStore } from '../store/store';
import { flush, hydrate, loadAll, startSync, stopSync } from '../store/cloud';
import { supabase } from '../lib/supabase';
import { downloadBlob } from '../lib/files';
import { downloadYearExcel } from '../lib/downloadYearExcel';
import { exportChoices, monthTab } from '../lib/yearMonths';
import { applyFactoryReset, applyRollover, closableMonths, closeError, factoryResetPayload, planRollover, rolloverPayload, type RolloverPlan } from '../lib/monthClose';
import { lastClosedMonth } from '../store/selectors';
import { fmtMonth, money, num, today } from '../lib/format';

const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

function backup(name: string) {
  downloadBlob(`${name}-${today()}.json`, new Blob([JSON.stringify(getDB(), null, 2)], { type: 'application/json' }));
}

/** Load everything again from the database after it was changed there. */
async function reload() {
  const db = await loadAll();
  stopSync();
  hydrate(db);
  startSync();
}

/* ======================= Start new month ======================= */

export function StartNewMonthModal({ onClose }: { onClose: () => void }) {
  const db = useStore();
  const months = useMemo(() => closableMonths(getDB()), [db]); // eslint-disable-line react-hooks/exhaustive-deps
  const [month, setMonth] = useState(months[months.length - 1] ?? '');
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busyExcel, setBusyExcel] = useState('');
  const [sure, setSure] = useState(false);
  const [working, setWorking] = useState(false);
  const plan: RolloverPlan | null = useMemo(() => (month ? planRollover(getDB(), month) : null), [db, month]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = lastClosedMonth(db);

  if (!plan) {
    return (
      <Modal title="Start new month" onClose={onClose} width={520} footer={<><span className="spacer" /><button className="btn btn-primary" onClick={onClose}>OK</button></>}>
        <p className="mc-lead">{last ? `${fmtMonth(last)} is already closed.` : 'There is no finished month to close yet.'} A month can be closed once it has ended — on or after the 1st of the next month.</p>
      </Modal>
    );
  }

  // the yearly file(s) holding the months being closed — a safety copy before anything is cleared
  const needExcel = [...new Set(plan.months.map((m) => m.slice(0, 4)))];
  const allSaved = needExcel.every((y) => saved.has(y));
  const clearing = plan.stock.length + plan.entries.length;
  const by = (k: string) => plan.stock.filter((m) => m.kind === k).length;

  const excel = async (year: string) => {
    setBusyExcel(year);
    try {
      const choice = exportChoices(getDB()).find((c) => c.key === year);
      if (!choice) throw new Error(`No records in ${year}`);
      const name = await downloadYearExcel(getDB(), choice);
      setSaved((s) => new Set(s).add(year));
      notify(`Saved ${name}`);
    } catch (e) {
      console.error(e);
      notify('Could not make the Excel file. Please try again.', 'error');
    } finally {
      setBusyExcel('');
    }
  };

  const run = async () => {
    setWorking(true);
    try {
      if (!(await flush())) throw new Error('Some changes are not saved yet (no internet?). Wait for “All changes saved” and try again.');
      const fresh = planRollover(getDB(), month); // re-check against the latest data
      backup(`backup-before-closing-${month}`);
      if (supabase) {
        // the closed-month records must have somewhere to go before anything is cleared
        const check = await supabase.from('month_archives').select('id', { count: 'exact', head: true });
        if (check.error) throw check.error;
        const { error } = await supabase.rpc('close_months', { p: rolloverPayload(fresh) });
        if (error) throw error;
        await reload();
      } else {
        useStore.setState({ ...applyRollover(getDB(), fresh) }); // local demo
      }
      notify(`${fmtMonth(month)} closed — ${fmtMonth(plan.nextMonth)} starts with the carried-forward stock and balances`);
      onClose();
    } catch (e) {
      console.error(e);
      notify(e instanceof Error && e.message.startsWith('Some changes') ? e.message : closeError(e), 'error');
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal
      title="Start new month"
      onClose={working ? () => undefined : onClose}
      width={860}
      footer={
        <>
          <label className="mc-sure">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={!allSaved} />
            <span>I have saved the yearly Excel file{needExcel.length > 1 ? 's' : ''} and checked the figures</span>
          </label>
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={working}>Cancel</button>
          <button className="btn btn-primary" onClick={run} disabled={!allSaved || !sure || working}>
            {working ? 'Closing…' : <>Close {fmtMonth(month).split(' ')[0]} <ArrowRight size={15} /> start {fmtMonth(plan.nextMonth).split(' ')[0]}</>}
          </button>
        </>
      }
    >
      <div className="mc">
        <div className="mc-top">
          <div>
            <span className="mc-kicker">Closing</span>
            {months.length > 1 ? (
              <select className="input mc-month" value={month} onChange={(e) => { setMonth(e.target.value); setSure(false); }}>
                {months.map((m) => <option key={m} value={m}>{fmtMonth(m)}{m < months[months.length - 1] ? ' (and everything before)' : ''}</option>)}
              </select>
            ) : (
              <strong className="mc-month-name">{fmtMonth(month)}</strong>
            )}
          </div>
          <ArrowRight size={20} className="mc-arrow" />
          <div>
            <span className="mc-kicker">New month</span>
            <strong className="mc-month-name">{fmtMonth(plan.nextMonth)}</strong>
          </div>
        </div>

        <ol className="mc-steps">
          <li className={allSaved ? 'done' : ''}>
            <div className="mc-step-head"><span className="mc-num">{allSaved ? <Check size={14} /> : 1}</span> Save the yearly Excel file{needExcel.length > 1 ? 's' : ''}</div>
            {needExcel.length ? (
              <>
                <p className="mc-note">A copy of the year so far, with a tab for {plan.months.map(monthTab).join(', ')}. Every entry cleared below is also kept in the database as a closed-month record, so this file can be downloaded again any time from “Yearly Excel” — keep this copy safe as well.</p>
                <div className="mc-excel">
                  {needExcel.map((y) => (
                    <button key={y} className={`btn ${saved.has(y) ? 'btn-done' : 'btn-primary'}`} onClick={() => excel(y)} disabled={!!busyExcel}>
                      {saved.has(y) ? <Check size={15} /> : <FileSpreadsheet size={15} />} {busyExcel === y ? 'Making file…' : `${y} Excel`}{saved.has(y) ? ' — saved' : ''}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="mc-note">No Stock IN / OUT or company payments to clear — nothing needs saving. The month is simply marked as closed.</p>
            )}
          </li>
          <li>
            <div className="mc-step-head"><span className="mc-num">2</span> Check what happens</div>
            <div className="mc-grid">
              <Group tone="carry" title="Carried forward to the new month">
                <Row label="Opening stock" value={`${plural(plan.carried.itemsWithStock, 'item')} in stock`} sub={`Remaining quantities become ${fmtMonth(plan.nextMonth).split(' ')[0]}’s opening stock · value ${money(plan.carried.stockValue)}`} />
                <Row label="Company balances" value={money(plan.carried.payable)} sub={`${plural(plan.companies.length, 'company', 'companies')} get a new opening balance (payable)`} />
                <Row label="Customer balances" value={money(plan.carried.receivable)} sub="To receive — unchanged, their records stay" />
                <Row label="Purchase rates" value="Kept" sub="Last rate of each item still prices stock and machine use" />
              </Group>
              <Group tone="clear" title={`Cleared (up to ${fmtMonth(month)})`}>
                <Row label="Stock IN" value={num(by('IN'))} />
                <Row label="Returns to companies" value={num(by('RETURN'))} />
                <Row label="Stock OUT to machines" value={num(by('OUT'))} />
                <Row label="Company payments & adjustments" value={num(plan.entries.length)} />
                <Row label="Total" value={plural(clearing, 'entry', 'entries')} strong sub="Kept as the closed-month record — still in the yearly Excel" />
              </Group>
              <Group tone="keep" title="Kept as they are">
                <Row label="Items, categories, machines, rate list" value={`${num(plan.carried.items)} items`} />
                <Row label="Companies, customers, employees" value={`${num(plan.carried.companies)} · ${num(plan.carried.customers)} · ${num(plan.kept.employees)}`} />
                <Row label="Open orders" value={num(plan.kept.openOrders)} sub="Pending, in production and completed-not-delivered" />
                <Row label="Everything else" value={plural(plan.kept.orders + plan.kept.production + plan.kept.receipts + plan.kept.expenses + plan.kept.stitches + plan.kept.attendance + plan.kept.adjustments + plan.kept.exchange, 'record')} sub={`Orders ${num(plan.kept.orders)}, production ${num(plan.kept.production)}, customer payments ${num(plan.kept.receipts)}, expenses ${num(plan.kept.expenses)}, stitches ${num(plan.kept.stitches)}, attendance ${num(plan.kept.attendance)}, stock adjustments ${num(plan.kept.adjustments)}, floor exchange ${num(plan.kept.exchange)} — stay in the app as they are`} />
              </Group>
            </div>
          </li>
          <li>
            <div className="mc-step-head"><span className="mc-num">3</span> Confirm</div>
            <p className="mc-note">
              After closing, {fmtMonth(month)} is locked: Stock IN / OUT and company payments can only be dated {fmtMonth(plan.nextMonth)} or later. All balances stay exactly as they are now. A backup file is downloaded automatically before anything changes, and the database applies everything in one step — either all of it or nothing.
            </p>
          </li>
        </ol>
      </div>
    </Modal>
  );
}

function Group({ title, tone, children }: { title: string; tone: 'carry' | 'clear' | 'keep'; children: ReactNode }) {
  return (
    <section className={`mc-group ${tone}`}>
      <h4>{title}</h4>
      <dl>{children}</dl>
    </section>
  );
}
function Row({ label, value, sub, strong }: { label: string; value: ReactNode; sub?: string; strong?: boolean }) {
  return (
    <div className={`mc-row ${strong ? 'strong' : ''}`}>
      <dt>{label}{sub && <small>{sub}</small>}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/* ======================= Factory reset ======================= */

export function FactoryResetModal({ onClose }: { onClose: () => void }) {
  const db = useStore();
  const [typed, setTyped] = useState('');
  const [working, setWorking] = useState(false);
  const ok = typed.trim() === 'RESET';
  const counts: [string, number][] = [
    ['Stock IN / OUT / adjustments', db.moves.length],
    ['Companies and their payments', db.companies.length + db.entries.length],
    ['Rate list', db.rates.length],
    ['Customers, orders, production, customer payments', db.customers.length + db.orders.length + db.production.length + db.receipts.length],
    ['Employees, stitches, attendance, advances, payroll', db.employees.length + db.stitches.length + db.attendance.length + db.advances.length + db.payroll.length],
    ['Expenses', db.expenses.length],
    ['Closed-month records', db.closings.length],
  ];

  const run = async () => {
    setWorking(true);
    try {
      await flush();
      backup('backup-before-factory-reset');
      if (supabase) {
        const { error } = await supabase.rpc('factory_reset', { p: factoryResetPayload() });
        if (error) throw error;
        await reload();
      } else {
        useStore.setState({ ...applyFactoryReset(getDB()) });
      }
      notify('Factory reset done — 112 items at zero stock');
      onClose();
    } catch (e) {
      console.error(e);
      notify(closeError(e), 'error');
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal
      title="Factory reset — wipe all business data"
      onClose={working ? () => undefined : onClose}
      width={600}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={working} autoFocus>Cancel</button>
          <button className="btn btn-danger" onClick={run} disabled={!ok || working}>{working ? 'Wiping…' : 'Wipe everything'}</button>
        </>
      }
    >
      <div className="fr">
        <div className="fr-alert">
          <ShieldAlert size={22} />
          <div>
            <strong>This deletes the whole business history and cannot be undone.</strong>
            <span>Only for starting the software from scratch. For the normal month-end, use “Start new month” instead.</span>
          </div>
        </div>
        <div className="mc-grid two">
          <Group tone="clear" title="Deleted">
            {counts.map(([l, n]) => <Row key={l} label={l} value={num(n)} />)}
          </Group>
          <Group tone="keep" title="Kept">
            <Row label="Item catalogue" value="112 items" sub="The original list, all at zero stock (items added later are removed)" />
            <Row label="Categories" value="5" sub="SEQ, ZARI, THREAD, DORI, PARTS" />
            <Row label="Machines" value={num(db.machines.length)} />
            <Row label="Factory name and owner login" value="Kept" />
          </Group>
        </div>
        <p className="mc-note"><Download size={13} style={{ verticalAlign: -2 }} /> A backup file of everything is downloaded first, just in case.</p>
        <label className="field">
          <span className="field-label"><TriangleAlert size={13} style={{ verticalAlign: -2, color: 'var(--danger)' }} /> Type <b>RESET</b> to confirm</span>
          <input className="input fr-input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="RESET" autoComplete="off" spellCheck={false} />
        </label>
      </div>
    </Modal>
  );
}

/** Small reminder shown on the Dashboard when last month can be closed */
export function CloseMonthReminder({ onOpen }: { onOpen: () => void }) {
  const db = useStore();
  const months = useMemo(() => closableMonths(getDB()), [db]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => (months.length ? planRollover(getDB(), months[months.length - 1]) : null), [db, months]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!plan || plan.stock.length + plan.entries.length === 0) return null;
  return (
    <div className="mc-reminder">
      <CalendarCheck2 size={18} />
      <span><b>{fmtMonth(months[months.length - 1])}</b> has ended. Save the yearly Excel and start the new month to carry stock and balances forward.</span>
      <button className="btn btn-sm" onClick={onOpen}>Start new month</button>
    </div>
  );
}
