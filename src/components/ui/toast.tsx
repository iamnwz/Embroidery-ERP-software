import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { quick } from './motion';

type Tone = 'success' | 'error';
interface ToastMsg {
  id: number;
  text: string;
  tone: Tone;
}

let listeners: ((t: ToastMsg) => void)[] = [];
let counter = 0;

/** Show a short message at the bottom-right. Usable from anywhere (including the store). */
export function notify(text: string, tone: Tone = 'success') {
  const t = { id: ++counter, text, tone };
  listeners.forEach((l) => l(t));
}

export function ToastHost() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const l = (t: ToastMsg) => {
      setList((x) => [...x, t]);
      setTimeout(() => setList((x) => x.filter((y) => y.id !== t.id)), t.tone === 'error' ? 6000 : 3000);
    };
    listeners.push(l);
    return () => {
      listeners = listeners.filter((x) => x !== l);
    };
  }, []);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
      {list.map((t) => (
        <motion.div key={t.id} layout className={`toast toast-${t.tone}`} initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, x: 24 }} transition={quick}>
          {t.tone === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
          <span>{t.text}</span>
          <button className="icon-btn" onClick={() => setList((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss">
            <X size={14} />
          </button>
        </motion.div>
      ))}
      </AnimatePresence>
    </div>
  );
}
