import { useState } from 'react';
import { Field, Modal, NumInput, TextWithList, confirmAction } from './ui';
import { notify } from './ui/toast';
import { MoveButtons } from './forms';
import { useStore } from '../store/store';
import { EXPENSE_CATEGORIES } from '../config';
import { money, today, uid } from '../lib/format';
import type { Expense } from '../types';

/** One daily expense. "Save & add next" keeps the date for the next one. */
export function ExpenseForm({ expense, onClose }: { expense?: Expense; onClose: () => void }) {
  const db = useStore();
  const [f, setF] = useState({
    date: expense?.date ?? today(),
    category: expense?.category ?? '',
    description: expense?.description ?? '',
    amount: (expense?.amount ?? '') as number | '',
    note: expense?.note ?? '',
  });
  const [saved, setSaved] = useState(0);
  const categories = [...new Set([...EXPENSE_CATEGORIES, ...db.expenses.map((e) => e.category)])];
  const descriptions = [...new Set(db.expenses.filter((e) => !f.category || e.category === f.category).map((e) => e.description ?? '').filter(Boolean))].sort();

  const save = (next: boolean) => {
    if (!f.date) return notify('Please choose the date', 'error');
    if (!f.category.trim()) return notify('Please choose or type the category', 'error');
    if (!f.amount || f.amount <= 0) return notify('Please enter the amount', 'error');
    db.save('expenses', { id: expense?.id ?? uid(), date: f.date, category: f.category.trim(), description: f.description.trim() || undefined, amount: Number(f.amount), note: f.note.trim() || undefined });
    notify(`Expense saved: ${money(Number(f.amount))} · ${f.category.trim()}`);
    if (next && !expense) {
      setSaved((n) => n + 1);
      setF({ ...f, category: '', description: '', amount: '', note: '' });
    } else onClose();
  };
  const del = async () => {
    if (!expense || !(await confirmAction(`Delete this expense of ${money(expense.amount)}?`))) return;
    db.remove('expenses', expense.id);
    onClose();
  };

  return (
    <Modal title={expense ? 'Edit expense' : 'Add expense'} onClose={onClose} width={560} footer={<MoveButtons onSave={save} onClose={onClose} saved={saved} addNext={!expense} onDelete={expense ? del : undefined} />}>
      <div className="form">
        <Field label="Date">
          <input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Amount (Rs)">
          <NumInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />
        </Field>
        <Field label="Category" wide>
          <div className="machine-pick">
            {categories.map((c) => (
              <button type="button" key={c} className={`mbtn ${f.category === c ? 'on' : ''}`} onClick={() => setF({ ...f, category: c })}>{c}</button>
            ))}
          </div>
        </Field>
        <Field label="Or type another category">
          <input className="input" value={categories.includes(f.category) ? '' : f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="e.g. Water" />
        </Field>
        <Field label="Description">
          <TextWithList listId="expense-desc" value={f.description} onChange={(v) => setF({ ...f, description: v })} options={descriptions} placeholder="e.g. Generator diesel" />
        </Field>
        <Field label="Notes" wide>
          <input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="optional" />
        </Field>
      </div>
      <p className="hint-line">Do not enter material or spare parts here if they go through Stock IN / OUT — their cost is already counted from Stock OUT.</p>
    </Modal>
  );
}
