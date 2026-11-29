import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SearchBox } from './ui';
import { useStore } from '../store/store';
import { byId, companyAccounts, customerAccounts, isLow, isOpenOrder, itemSearchText, itemTitle, moveAmount, producedByOrder, stockByItem } from '../store/selectors';
import { fmtShort, matches, money, num } from '../lib/format';

interface Hit {
  key: string;
  title: string;
  right: string;
  to: string;
  danger?: boolean;
}

/** One box that finds items (name, code, size, type), companies, bill numbers, orders, customers, employees, expenses and machines. */
export function GlobalSearch() {
  const db = useStore();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  // Ctrl+K or "/" jumps to the search box
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName);
      if ((e.ctrlKey && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        wrap.current?.querySelector('input')?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const groups = useMemo(() => {
    if (!q.trim()) return [];
    const cats = byId(db.categories);
    const companies = byId(db.companies);
    const stock = stockByItem(db);
    const acc = companyAccounts(db);

    const items: Hit[] = db.items
      .filter((i) => matches(q, itemSearchText(i, cats), companies.get(i.companyId ?? '')?.name))
      .sort((a, b) => Number(b.active) - Number(a.active))
      .slice(0, 8)
      .map((i) => {
        const s = stock.get(i.id) || 0;
        return { key: i.id, title: `${cats.get(i.categoryId)?.name ?? ''} — ${i.group ? `${i.group} · ` : ''}${itemTitle(i, cats.get(i.categoryId))}${i.active ? '' : ' (not in use)'}`, right: `In stock: ${num(s, 2)}${i.unit ? ` ${i.unit}` : ''}${isLow(i, s) ? ' · LOW' : ''}`, to: `/inventory?item=${i.id}`, danger: isLow(i, s) };
      });
    const comps: Hit[] = db.companies
      .filter((c) => matches(q, c.name, c.city, c.phone))
      .slice(0, 6)
      .map((c) => ({ key: c.id, title: c.name, right: `Payable ${money(acc.get(c.id)?.balance ?? 0)}`, to: `/companies?open=${c.id}` }));
    // bills: Stock IN lines with the same bill number + company
    const billMap = new Map<string, { bill: string; companyId?: string; date: string; lines: number; amount: number }>();
    for (const m of db.moves) {
      if (!m.billNo || (m.kind !== 'IN' && m.kind !== 'RETURN')) continue;
      if (!matches(q, 'bill', m.billNo, companies.get(m.companyId ?? '')?.name)) continue;
      const k = `${m.billNo}|${m.companyId}`;
      const b = billMap.get(k) ?? { bill: m.billNo, companyId: m.companyId, date: m.date, lines: 0, amount: 0 };
      b.lines++;
      b.amount += m.kind === 'IN' ? moveAmount(m) : -moveAmount(m);
      billMap.set(k, b);
    }
    const bills: Hit[] = [...billMap.values()]
      .filter(() => /\d/.test(q) || /bill/i.test(q))
      .slice(0, 6)
      .map((b) => ({ key: `${b.bill}|${b.companyId}`, title: `Bill ${b.bill} — ${companies.get(b.companyId ?? '')?.name ?? ''} · ${fmtShort(b.date)}`, right: `${b.lines} item${b.lines > 1 ? 's' : ''} · ${money(b.amount)}`, to: `/stock?view=in&q=${encodeURIComponent(b.bill)}` }));
    const custs = byId(db.customers);
    const cacc = customerAccounts(db);
    const produced = producedByOrder(db);
    const orders: Hit[] = db.orders
      .filter((o) => matches(q, 'order', o.orderNo, o.design, o.garment, custs.get(o.customerId)?.name, o.status))
      .sort((a, b) => Number(isOpenOrder(b)) - Number(isOpenOrder(a)) || b.date.localeCompare(a.date))
      .slice(0, 6)
      .map((o) => ({ key: o.id, title: `${o.orderNo} — ${custs.get(o.customerId)?.name ?? ''} · ${o.design}${o.garment ? ` (${o.garment})` : ''}`, right: `${o.status} · ${num(produced.get(o.id) || 0)}/${num(o.qty)} pcs`, to: `/orders?open=${o.id}` }));
    const customerHits: Hit[] = db.customers
      .filter((c) => matches(q, c.name, c.city, c.phone))
      .slice(0, 6)
      .map((c) => ({ key: c.id, title: c.name, right: `To receive ${money(cacc.get(c.id)?.balance ?? 0)}`, to: `/customers?open=${c.id}` }));
    const employeeHits: Hit[] = db.employees
      .filter((e) => matches(q, e.name, e.role, e.phone))
      .slice(0, 6)
      .map((e) => ({ key: e.id, title: e.name, right: `${e.role ?? 'Employee'}${e.active ? '' : ' (left)'}`, to: `/employees?open=${e.id}` }));
    const expenseHits: Hit[] = db.expenses
      .filter((e) => matches(q, 'expense', e.category, e.description, e.note))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6)
      .map((e) => ({ key: e.id, title: `${e.category}${e.description ? ` — ${e.description}` : ''} · ${fmtShort(e.date)}`, right: money(e.amount), to: `/expenses?open=${e.id}` }));
    const machines: Hit[] = db.machines
      .filter((m) => matches(q, 'machine', m.name))
      .slice(0, 4)
      .map((m) => ({ key: m.id, title: `Machine ${m.name}${m.active ? '' : ' (not in use)'}`, right: 'Machine expenses', to: `/expenses?machine=${m.id}` }));

    return ([
      ['Stock items', items],
      ['Companies', comps],
      ['Bills', bills],
      ['Orders', orders],
      ['Customers', customerHits],
      ['Employees', employeeHits],
      ['Expenses', expenseHits],
      ['Machines', machines],
    ] as [string, Hit[]][]).filter(([, l]) => l.length);
  }, [db, q]);

  const all = groups.flatMap(([, l]) => l);
  const go = (h: Hit) => {
    nav(h.to);
    setQ('');
    setOpen(false);
  };

  return (
    <div
      className="gsearch"
      ref={wrap}
      onFocus={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && all[0]) go(all[0]);
        if (e.key === 'Escape') {
          setQ('');
          setOpen(false);
        }
      }}
    >
      <SearchBox value={q} onChange={(v) => { setQ(v); setOpen(true); }} placeholder="Search anything…" />
      {open && q.trim() && (
        <div className="gsearch-panel" role="listbox">
          {groups.length === 0 ? (
            <div className="gsearch-empty">Nothing found for “{q}”.</div>
          ) : (
            groups.map(([title, list]) => (
              <div key={title} className="gsearch-group">
                <h4>{title}</h4>
                {list.map((h) => (
                  <div key={h.key} className={`gsearch-row ${h === all[0] ? 'hi' : ''}`} role="option" onMouseDown={(e) => { e.preventDefault(); go(h); }}>
                    <span className="t">{h.title}</span>
                    <span className={`r ${h.danger ? 'text-danger' : ''}`}>{h.right}</span>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
