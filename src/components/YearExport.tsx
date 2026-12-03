import { useMemo, useState } from 'react';
import { BookOpenCheck, Download, FileSpreadsheet, Lock } from 'lucide-react';
import { Modal } from './ui';
import { notify } from './ui/toast';
import { useStore, getDB } from '../store/store';
import { downloadYearExcel } from '../lib/downloadYearExcel';
import { exportChoices, monthTab } from '../lib/yearMonths';
import { closingOf } from '../store/selectors';

const PARTS = ['Monthly profit summary', 'Stock & inventory movement', 'Companies / suppliers', 'Customers & orders', 'Staff payroll & advances', 'Daily expenses'];

/** Popup: download the yearly history book — one Excel tab per month, each month on one sheet. */
export function YearExportModal({ onClose, initial }: { onClose: () => void; initial?: string }) {
  const db = useStore();
  const choices = useMemo(() => exportChoices(getDB()), [db]); // eslint-disable-line react-hooks/exhaustive-deps
  const [key, setKey] = useState(initial && choices.some((c) => c.key === initial) ? initial : choices[0].key);
  const [busy, setBusy] = useState(false);
  const choice = choices.find((c) => c.key === key) ?? choices[0];

  const download = async () => {
    setBusy(true);
    try {
      const name = await downloadYearExcel(getDB(), choice);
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
      title="Yearly Excel record"
      onClose={onClose}
      width={600}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={download} disabled={busy || !choice.months.length}>
            <Download size={16} /> {busy ? 'Making file…' : `Download ${choice.key === 'all' ? 'all months' : choice.key}`}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        <p className="muted" style={{ margin: 0 }}>
          One Excel file for the whole year: a <b>Summary</b> tab, then <b>one tab per month</b>. Each month’s complete record is on a single sheet, top to bottom. Closed months come back in full from the saved records, so you can download this again any time.
        </p>
        {choices.length > 1 && (
          <div className="year-choices" role="radiogroup" aria-label="Which months">
            {choices.map((c) => (
              <button key={c.key} role="radio" aria-checked={c.key === key} className={`btn btn-sm ${c.key === key ? 'btn-primary' : ''}`} onClick={() => setKey(c.key)}>
                {c.label}
              </button>
            ))}
          </div>
        )}
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>Tabs in the file</div>
          {choice.months.length ? (
            <div className="tab-list">
              <span className="tab-summary"><BookOpenCheck size={13} /> Summary</span>
              {choice.months.map((m) => (
                <span key={m} title={closingOf(db, m) ? 'Closed month' : 'Open month'}>
                  {closingOf(db, m) ? <Lock size={12} /> : <FileSpreadsheet size={13} />} {monthTab(m)}
                </span>
              ))}
            </div>
          ) : (
            <div className="notice">Nothing has been entered yet.</div>
          )}
        </div>
        <div>
          <div className="field-label" style={{ marginBottom: 6 }}>Each month sheet, top to bottom</div>
          <ol className="part-list">
            {PARTS.map((p) => <li key={p}>{p}</li>)}
          </ol>
        </div>
      </div>
    </Modal>
  );
}

/** Button that opens the yearly export popup */
export function YearExportButton({ primary, label = 'Yearly Excel' }: { primary?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn ${primary ? 'btn-primary' : ''}`} onClick={() => setOpen(true)}>
        <FileSpreadsheet size={16} /> {label}
      </button>
      {open && <YearExportModal onClose={() => setOpen(false)} />}
    </>
  );
}
