import { useMemo, useState } from 'react';
import { Copy, Printer } from 'lucide-react';
import { Chips, Field, Modal } from './ui';
import { notify } from './ui/toast';
import { getDB } from '../store/store';
import { useStore } from '../store/store';
import { printHTML, statementHTML, statementText, type Party } from '../lib/statement';
import { addMonths, currentMonth, today } from '../lib/format';

type Range = 'all' | 'month' | 'last' | 'custom';

const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
};

/** Print / PDF statement of a company or customer ledger, for sending on WhatsApp */
export function StatementModal({ party, id, onClose }: { party: Party; id: string; onClose: () => void }) {
  const db = useStore();
  const [range, setRange] = useState<Range>('all');
  const [from, setFrom] = useState(`${currentMonth()}-01`);
  const [to, setTo] = useState(today());
  const opt = useMemo(() => {
    const cm = currentMonth();
    const lm = addMonths(cm, -1);
    if (range === 'month') return { from: `${cm}-01`, to: today() };
    if (range === 'last') return { from: `${lm}-01`, to: monthEnd(lm) };
    if (range === 'custom') return { from, to };
    return {};
  }, [range, from, to]);
  const html = useMemo(() => statementHTML(getDB(), party, id, opt), [db, party, id, opt]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyText = async () => {
    const text = statementText(getDB(), party, id, opt);
    try {
      await navigator.clipboard.writeText(text);
      notify('Summary copied — paste it in WhatsApp with the PDF');
    } catch {
      notify('Could not copy on this device', 'error');
    }
  };

  return (
    <Modal
      title="Statement — print or save as PDF"
      onClose={onClose}
      width={980}
      footer={
        <>
          <span className="muted small">In the print window choose “Save as PDF”, then send the file on WhatsApp.</span>
          <span className="spacer" />
          <button className="btn" onClick={copyText}><Copy size={15} /> Copy summary text</button>
          <button className="btn btn-primary" onClick={() => printHTML(html)}><Printer size={15} /> Print / Save PDF</button>
        </>
      }
    >
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <Chips options={[{ id: 'all' as Range, label: 'Full ledger' }, { id: 'month' as Range, label: 'This month' }, { id: 'last' as Range, label: 'Last month' }, { id: 'custom' as Range, label: 'Dates…' }]} value={range} onChange={setRange} />
        {range === 'custom' && (
          <>
            <Field label="From"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </>
        )}
      </div>
      <iframe className="print-preview" title="Statement preview" srcDoc={html} />
    </Modal>
  );
}

/** Same print window for a ready HTML page (order bill) */
export { printHTML };
