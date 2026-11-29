import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import type { Category, Item } from '../types';
import { matches, num } from '../lib/format';
import { isLow, itemSearchText, itemTitle } from '../store/selectors';

/**
 * Type a few letters — "seq 301", "3mm plane", "zari 1507", "bobin white" — and pick the item.
 * Every row shows the category, the identifying fields and the stock in hand.
 */
export function ItemPicker({
  items,
  categories,
  stock,
  value,
  onChange,
  autoFocus,
}: {
  items: Item[];
  categories: Category[];
  stock: Map<string, number>;
  value: string;
  onChange: (id: string) => void;
  autoFocus?: boolean;
}) {
  const cats = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const selected = items.find((i) => i.id === value);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const list = useMemo(
    () =>
      items
        .filter((i) => i.active || i.id === value)
        .filter((i) => !cat || i.categoryId === cat)
        .filter((i) => matches(q, itemSearchText(i, cats)))
        .slice(0, 60),
    [items, q, cat, cats, value],
  );

  const pick = (i: Item) => {
    onChange(i.id);
    setQ('');
    setOpen(false);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHi((h) => Math.min(list.length - 1, h + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHi((h) => Math.max(0, h - 1));
    } else if (e.key === 'Enter' && open && list[hi]) {
      e.preventDefault();
      pick(list[hi]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  const row = (i: Item) => {
    const c = cats.get(i.categoryId);
    return (
      <>
        <span className="picker-cat">{c?.name}</span>
        <span className="picker-name">
          {i.group && <span className="muted">{i.group} · </span>}
          {itemTitle(i, c)}
        </span>
      </>
    );
  };

  return (
    <div className="picker">
      {selected && !open ? (
        <button type="button" className="picker-selected" onClick={() => { setOpen(true); setTimeout(() => inputRef.current?.focus(), 0); }}>
          <span className="picker-sel-main">{row(selected)}</span>
          <span className="picker-stock">In stock: <b>{num(stock.get(selected.id) || 0, 2)}</b>{selected.unit ? ` ${selected.unit}` : ''}</span>
          <X size={14} className="muted" />
        </button>
      ) : (
        <>
          <div className="picker-input">
            <Search size={16} />
            <input
              ref={inputRef}
              className="input"
              value={q}
              autoFocus={autoFocus}
              placeholder="Type item — e.g. seq 301, 3mm plane, zari 1507, bobin white"
              onChange={(e) => {
                setQ(e.target.value);
                setHi(0);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              onKeyDown={onKey}
            />
          </div>
          {open && (
            <div className="picker-cats" onMouseDown={(e) => e.preventDefault()}>
              {[{ id: '', name: 'All' }, ...categories].map((c) => (
                <button type="button" key={c.id} className={`chip ${cat === c.id ? 'active' : ''}`} onClick={() => { setCat(c.id); setHi(0); }}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {open && (
        <div className="picker-list" role="listbox">
          {list.length === 0 ? (
            <div className="picker-empty">No item found. Add it first on the Inventory page.</div>
          ) : (
            list.map((i, k) => {
              const qty = stock.get(i.id) || 0;
              return (
                <div
                  key={i.id}
                  role="option"
                  aria-selected={k === hi}
                  className={`picker-row ${k === hi ? 'hi' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(i);
                  }}
                  onMouseEnter={() => setHi(k)}
                >
                  {row(i)}
                  <span className={`picker-qty ${isLow(i, qty) ? 'text-danger' : ''}`}>
                    {num(qty, 2)}
                    {i.unit && <span className="muted" style={{ fontWeight: 400 }}> {i.unit}</span>}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
