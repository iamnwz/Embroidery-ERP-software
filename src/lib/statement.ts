// Printable statements (company / customer ledger) and order bills.
// They are plain HTML pages: shown as a preview, then printed — "Save as PDF" in the print
// window gives a PDF to send on WhatsApp.

import type { DB, Order } from '../types';
import { companyAccounts, companyLedger, customerAccounts, customerLedger, orderBilled, orderTotal, producedByOrder } from '../store/selectors';
import { fmtDate, money, num, today } from './format';

export type Party = 'company' | 'customer';

interface Row {
  date: string;
  cells: string[]; // text columns
  qty?: number;
  rate?: number;
  plus: number; // adds to the balance (company: purchase / customer: billed)
  minus: number; // reduces it (company: payment / customer: received)
  balance: number;
  opening?: boolean;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const n0 = (v: number) => (v ? num(v) : '');

function partyRows(db: DB, party: Party, id: string): Row[] {
  if (party === 'company')
    return companyLedger(db, id).map((r) => ({ date: r.date, cells: [r.bill, r.description, [r.item, r.size].filter(Boolean).join(' · ')], qty: r.qty, rate: r.rate, plus: r.credit, minus: r.debit, balance: r.balance, opening: r.source.kind === 'opening' }));
  return customerLedger(db, id).map((r) => ({ date: r.date, cells: [r.ref, r.description, r.design], qty: r.qty, rate: r.rate, plus: r.billed, minus: r.received, balance: r.balance, opening: r.source.kind === 'opening' }));
}

export interface StatementOptions {
  from?: string; // YYYY-MM-DD, empty = from the start
  to?: string; // empty = up to today
}

/** Statement data for a period: balance brought forward, the period's entries, totals and closing balance */
export function statementData(db: DB, party: Party, id: string, opt: StatementOptions) {
  const all = partyRows(db, party, id);
  const from = opt.from || '';
  const to = opt.to || '9999-12-31';
  const before = from ? all.filter((r) => r.opening || r.date < from) : [];
  const broughtForward = before.length ? before[before.length - 1].balance : 0;
  const rows = all.filter((r) => (from ? !r.opening && r.date >= from : true) && (r.opening || r.date <= to));
  const plus = rows.reduce((s, r) => s + (r.opening ? 0 : r.plus), 0);
  const minus = rows.reduce((s, r) => s + (r.opening ? 0 : r.minus), 0);
  const closing = rows.length ? rows[rows.length - 1].balance : broughtForward;
  return { rows, broughtForward, plus, minus, closing, hasForward: !!from };
}

const CSS = `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Inter, "Segoe UI", Arial, sans-serif; color: #1c211e; font-size: 12px; margin: 0; padding: 18px; background: #fff; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1c211e; padding-bottom: 10px; margin-bottom: 14px; }
  .firm { font-size: 20px; font-weight: 700; letter-spacing: .02em; }
  .doc { text-align: right; }
  .doc b { display: block; font-size: 15px; text-transform: uppercase; letter-spacing: .06em; }
  .muted { color: #6b736e; }
  .to { margin-bottom: 12px; line-height: 1.5; }
  .to .name { font-size: 15px; font-weight: 700; }
  .sum { display: flex; gap: 8px; margin: 0 0 14px; }
  .sum div { flex: 1; border: 1px solid #d9dedb; border-radius: 6px; padding: 7px 10px; }
  .sum span { display: block; color: #6b736e; font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em; }
  .sum strong { font-size: 14px; font-variant-numeric: tabular-nums; }
  .sum .due { background: #f4f6f5; border-color: #1c211e; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #1f2a24; color: #fff; font-weight: 600; font-size: 11px; text-align: left; padding: 6px 7px; }
  td { border-bottom: 1px solid #e3e7e5; padding: 5px 7px; vertical-align: top; }
  tr:nth-child(even) td { background: #fafbfa; }
  .r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .nw { white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 2px solid #1c211e; border-bottom: 0; background: #fff !important; }
  .bf td { font-style: italic; color: #4b524e; }
  .total-due { margin-top: 16px; text-align: right; font-size: 16px; }
  .total-due b { font-size: 19px; }
  .foot { margin-top: 26px; display: flex; justify-content: space-between; color: #6b736e; font-size: 10.5px; }
  .sign { border-top: 1px solid #9aa29d; padding-top: 4px; width: 180px; text-align: center; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 14px; }
  .grid2 div { display: flex; justify-content: space-between; border-bottom: 1px dotted #cfd5d2; padding: 3px 0; }
  .ref-img { max-width: 160px; max-height: 160px; border: 1px solid #d9dedb; border-radius: 6px; float: right; margin-left: 16px; }
`;

const page = (title: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;

const header = (db: DB, docTitle: string, sub: string) => `
  <div class="head">
    <div><div class="firm">${esc(db.settings.factoryName)}</div><div class="muted">Embroidery</div></div>
    <div class="doc"><b>${esc(docTitle)}</b><span class="muted">${esc(sub)}</span></div>
  </div>`;

const footer = () => `<div class="foot"><span>Printed on ${esc(fmtDate(today()))}</span><span class="sign">Signature</span></div>`;

/** Ledger statement of a company or customer as a printable HTML page */
export function statementHTML(db: DB, party: Party, id: string, opt: StatementOptions) {
  const who = party === 'company' ? db.companies.find((c) => c.id === id) : db.customers.find((c) => c.id === id);
  if (!who) return page('Statement', '<p>Not found</p>');
  const d = statementData(db, party, id, opt);
  const isCo = party === 'company';
  const plusLabel = isCo ? 'Credit (purchase)' : 'Billed';
  const minusLabel = isCo ? 'Debit (paid)' : 'Received';
  const dueLabel = isCo ? (d.closing >= 0 ? 'Balance payable' : 'Paid in advance') : d.closing >= 0 ? 'Balance due' : 'Advance with us';
  const period = opt.from || opt.to ? `${opt.from ? fmtDate(opt.from) : 'Start'} – ${fmtDate(opt.to || today())}` : `Up to ${fmtDate(opt.to || today())}`;
  const cols = isCo ? ['Bill', 'Description', 'Item / Size'] : ['Order / Ref', 'Description', 'Design'];
  const contact = [who.phone, who.city].filter(Boolean).join(' · ');

  const body = `
    ${header(db, 'Statement of account', period)}
    <div class="to"><span class="muted">${isCo ? 'Company' : 'Customer'}</span><div class="name">${esc(who.name)}</div>${contact ? `<div class="muted">${esc(contact)}</div>` : ''}</div>
    <div class="sum">
      ${d.hasForward ? `<div><span>Brought forward</span><strong>${esc(money(d.broughtForward))}</strong></div>` : ''}
      ${!d.hasForward && d.rows[0]?.opening ? `<div><span>Opening balance</span><strong>${esc(money(d.rows[0].balance))}</strong></div>` : ''}
      <div><span>${esc(isCo ? 'Purchases' : 'Billed')}</span><strong>${esc(money(d.plus))}</strong></div>
      <div><span>${esc(isCo ? 'Paid' : 'Received')}</span><strong>${esc(money(d.minus))}</strong></div>
      <div class="due"><span>${esc(dueLabel)}</span><strong>${esc(money(Math.abs(d.closing)))}</strong></div>
    </div>
    <table>
      <thead><tr><th>#</th><th>Date</th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}<th class="r">Qty</th><th class="r">Rate</th><th class="r">${esc(plusLabel)}</th><th class="r">${esc(minusLabel)}</th><th class="r">Balance</th></tr></thead>
      <tbody>
        ${d.hasForward ? `<tr class="bf"><td></td><td class="nw">${esc(fmtDate(opt.from))}</td><td></td><td>Balance brought forward</td><td></td><td></td><td></td><td></td><td></td><td class="r"><b>${esc(num(d.broughtForward))}</b></td></tr>` : ''}
        ${d.rows
          .map(
            (r, i) => `<tr><td class="muted">${i + 1}</td><td class="nw">${esc(r.date ? fmtDate(r.date) : '—')}</td>${r.cells.map((c) => `<td>${esc(c)}</td>`).join('')}<td class="r">${r.qty !== undefined ? esc(num(r.qty, 2)) : ''}</td><td class="r">${r.rate !== undefined ? esc(num(r.rate, 2)) : ''}</td><td class="r">${r.opening ? '' : esc(n0(r.plus))}</td><td class="r">${r.opening ? '' : esc(n0(r.minus))}</td><td class="r"><b>${esc(num(r.balance))}</b></td></tr>`,
          )
          .join('')}
        ${d.rows.length === 0 && !d.hasForward ? '<tr><td colspan="10" class="muted">No entries in this period.</td></tr>' : ''}
      </tbody>
      <tfoot><tr><td></td><td colspan="${cols.length + 3}">Total</td><td class="r">${esc(num(d.plus))}</td><td class="r">${esc(num(d.minus))}</td><td class="r">${esc(num(d.closing))}</td></tr></tfoot>
    </table>
    <div class="total-due">${esc(dueLabel)}: <b>${esc(money(Math.abs(d.closing)))}</b></div>
    ${footer()}`;
  return page(`Statement - ${who.name}`, body);
}

/** One-line summary to paste in a WhatsApp message */
export function statementText(db: DB, party: Party, id: string, opt: StatementOptions) {
  const who = party === 'company' ? db.companies.find((c) => c.id === id) : db.customers.find((c) => c.id === id);
  const d = statementData(db, party, id, opt);
  const bal = party === 'company' ? companyAccounts(db).get(id)?.balance : customerAccounts(db).get(id)?.balance;
  const label = party === 'company' ? 'Balance payable' : 'Balance due';
  return [
    `*${db.settings.factoryName}*`,
    `Statement: ${who?.name ?? ''}${opt.from ? ` (${fmtDate(opt.from)} – ${fmtDate(opt.to || today())})` : ''}`,
    d.hasForward ? `Brought forward: ${money(d.broughtForward)}` : '',
    `${party === 'company' ? 'Purchases' : 'Billed'}: ${money(d.plus)}`,
    `${party === 'company' ? 'Paid' : 'Received'}: ${money(d.minus)}`,
    `*${label}: ${money(d.closing)}*`,
    opt.to && bal !== undefined && bal !== d.closing ? `(Current balance today: ${money(bal)})` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Bill for one order: order details, amount, received against it, balance of the order */
export function orderBillHTML(db: DB, order: Order) {
  const customer = db.customers.find((c) => c.id === order.customerId);
  const paid = db.receipts.filter((r) => r.orderId === order.id && r.kind === 'PAYMENT');
  const received = paid.reduce((s, r) => s + r.amount, 0);
  const billed = orderBilled(order);
  const made = producedByOrder(db).get(order.id) || 0;
  const accBal = customerAccounts(db).get(order.customerId)?.balance ?? 0;
  const body = `
    ${header(db, 'Bill', `${order.orderNo} · ${fmtDate(order.date)}`)}
    ${order.image ? `<img class="ref-img" src="${esc(order.image)}" alt="">` : ''}
    <div class="to"><span class="muted">Customer</span><div class="name">${esc(customer?.name ?? '')}</div>${customer && [customer.phone, customer.city].filter(Boolean).length ? `<div class="muted">${esc([customer.phone, customer.city].filter(Boolean).join(' · '))}</div>` : ''}</div>
    <div class="grid2">
      <div><span class="muted">Order #</span><b>${esc(order.orderNo)}</b></div>
      <div><span class="muted">Order date</span><b>${esc(fmtDate(order.date))}</b></div>
      <div><span class="muted">Design</span><b>${esc(order.design)}</b></div>
      <div><span class="muted">Garment</span><b>${esc(order.garment ?? '—')}</b></div>
      <div><span class="muted">Delivery date</span><b>${esc(order.deliveryDate ? fmtDate(order.deliveryDate) : '—')}</b></div>
      <div><span class="muted">Status</span><b>${esc(order.status)}</b></div>
    </div>
    <table style="clear:both">
      <thead><tr><th>Description</th><th class="r">Qty (pcs)</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
      <tbody><tr><td>${esc(order.design)}${order.garment ? ` — ${esc(order.garment)}` : ''}${order.status === 'Cancelled' ? ' (CANCELLED)' : ''}<div class="muted">Produced so far: ${esc(num(made))} pcs</div></td><td class="r">${esc(num(order.qty))}</td><td class="r">${esc(num(order.rate, 2))}</td><td class="r">${esc(num(orderTotal(order)))}</td></tr></tbody>
      <tfoot>
        <tr><td colspan="3">Bill amount</td><td class="r">${esc(num(billed))}</td></tr>
        ${paid.map((r) => `<tr><td colspan="3" style="font-weight:400">Received ${esc(fmtDate(r.date))} · ${esc(r.method ?? '')}${r.reference ? ` · ${esc(r.reference)}` : ''}</td><td class="r" style="font-weight:400">− ${esc(num(r.amount))}</td></tr>`).join('')}
        <tr><td colspan="3">Balance of this order</td><td class="r">${esc(num(billed - received))}</td></tr>
      </tfoot>
    </table>
    <div class="total-due">Total account balance (all orders): <b>${esc(money(accBal))}</b></div>
    ${footer()}`;
  return page(`Bill ${order.orderNo} - ${customer?.name ?? ''}`, body);
}

/** Opens the browser's print window for an HTML page (choose "Save as PDF" to get a PDF) */
export function printHTML(html: string) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const go = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  // wait for images (order picture) before printing
  const imgs = [...doc.images].filter((i) => !i.complete);
  if (!imgs.length) setTimeout(go, 50);
  else Promise.all(imgs.map((i) => new Promise((r) => (i.onload = i.onerror = r)))).then(go);
}
