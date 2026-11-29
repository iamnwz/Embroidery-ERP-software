import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FileSpreadsheet, Download } from 'lucide-react';
import { Modal } from './ui';
import { notify } from './ui/toast';
import { useStore, getDB } from '../store/store';
import { moveAmount } from '../store/selectors';
import { addMonths, currentMonth, fmtMonth, money } from '../lib/format';
import { downloadMonthExcel } from '../lib/downloadMonthExcel';

const TABS = ['Summary', 'Stock', 'Stock IN', 'Stock OUT', 'Machine Usage', 'Companies', 'Company Ledger', 'Rate List'];

/** Popup: choose a month and download that month's stock and company accounts as one Excel file. */
export function MonthExportModal({ onClose }: { onClose: () => void }) {
  const db = useStore();
  const [month, setMonth] = useState(currentMonth());
  const [busy, setBusy] = useState(false);
  const h = useMemo(() => {
    const inM = (d: string) => d.slice(0, 7) === month;
    const ins = db.moves.filter((m) => m.kind === 'IN' && inM(m.date));
    return {
      received: ins.reduce((s, m) => s + moveAmount(m), 0),
      inLines: ins.length,
      outLines: db.moves.filter((m) => m.kind === 'OUT' && inM(m.date)).length,
      paid: db.entries.filter((e) => e.kind === 'PAYMENT' && inM(e.date)).reduce((s, e) => s + e.amount, 0),
    };
  }, [db, month]);
  const isFuture = month > currentMonth();

  const download = async () => {
    setBusy(true);
    try {
      const name = await downloadMonthExcel(getDB(), month);
      notify(`Saved ${name}`);
      onClose();
    } catch (e) {
      console.error(e);
      notify('Could not make the Excel file. Please try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Month-end Excel file"
      onClose={onClose}
      width={560}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={download} disabled={busy || isFuture}>
            <Download size={16} /> {busy ? 'Making file…' : `Download ${fmtMonth(month).split(' ')[0]} Excel`}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <p className="muted" style={{ margin: 0 }}>
          Saves the month’s stock statement, Stock IN / OUT, machine usage, company balances and rate list in one Excel file (.xlsx). Keep it in a folder such as <b>Stock Records / {month.slice(0, 4)}</b> to build your yearly record.
        </p>
        <div className="month-pick">
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft size={20} /></button>
          <strong>{fmtMonth(month)}</strong>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight size={20} /></button>
        </div>
        {isFuture ? (
          <div className="notice">This month has not started yet.</div>
        ) : (
          <div className="calc" style={{ gridColumn: 'auto' }}>
            <div><span>Material received</span><strong>{money(h.received)}</strong></div>
            <div><span>Stock IN lines</span><strong>{h.inLines}</strong></div>
            <div><span>Stock OUT lines</span><strong>{h.outLines}</strong></div>
            <div><span>Paid to companies</span><strong>{money(h.paid)}</strong></div>
          </div>
        )}
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>The file will have these tabs</div>
          <div className="tab-list">
            {TABS.map((t) => (
              <span key={t}><FileSpreadsheet size={13} /> {t}</span>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Button that opens the month-end export popup */
export function MonthExportButton({ primary, label = 'Month-end Excel' }: { primary?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn ${primary ? 'btn-primary' : ''}`} onClick={() => setOpen(true)}>
        <FileSpreadsheet size={16} /> {label}
      </button>
      {open && <MonthExportModal onClose={() => setOpen(false)} />}
    </>
  );
}
