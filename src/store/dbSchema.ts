// How each part of the app's data maps to a Supabase table.
// Order matters: parents first (used for saving), children are deleted first.
// Tables of the earlier modules that are not used any more (salaries, purchases) are
// intentionally not listed, so the app never reads or changes them.

import type { DB } from '../types';

export type Collection = Exclude<keyof DB, 'settings'>;

export interface TableDef {
  key: Collection;
  table: string;
  /** database columns (snake_case) besides id */
  cols: string[];
  /** columns that are numbers (Postgres numeric can come back as text) */
  nums?: string[];
  /** database column → app field, where the names differ */
  alias?: Record<string, string>;
  /** table added by a later database update: if it is not there yet the app still opens */
  optional?: boolean;
}

export const TABLES: TableDef[] = [
  { key: 'categories', table: 'categories', cols: ['name', 'fields', 'groups', 'unit', 'sort'], nums: ['sort'] },
  { key: 'companies', table: 'suppliers', cols: ['name', 'phone', 'city', 'notes', 'opening_balance', 'opening_date'], nums: ['opening_balance'] },
  { key: 'machines', table: 'machines', cols: ['name', 'active'] },
  {
    key: 'items',
    table: 'items',
    cols: ['category_id', 'grp', 'name', 'size', 'type', 'code', 'description', 'gaz', 'unit', 'company_id', 'opening_qty', 'opening_rate', 'min_qty', 'notes', 'active'],
    nums: ['opening_qty', 'opening_rate', 'min_qty'],
    alias: { grp: 'group' },
  },
  { key: 'rates', table: 'rates', cols: ['item_id', 'company_id', 'rate', 'effective_date', 'gaz', 'note'], nums: ['rate'] },
  {
    key: 'moves',
    table: 'stock',
    cols: ['date', 'type', 'item_id', 'qty', 'company_id', 'bill_no', 'rate', 'machine_id', 'note'],
    nums: ['qty', 'rate'],
    alias: { type: 'kind' },
  },
  {
    key: 'entries',
    table: 'supplier_payments',
    cols: ['supplier_id', 'date', 'kind', 'side', 'amount', 'method', 'reference', 'note'],
    nums: ['amount'],
    alias: { supplier_id: 'companyId' },
  },
  {
    key: 'employees',
    table: 'employees',
    cols: ['name', 'designation', 'phone', 'machine_id', 'shift', 'join_date', 'active', 'notes', 'pay_type', 'pay_rate', 'bonus_rules'],
    nums: ['pay_rate'],
    alias: { designation: 'role' },
  },
  { key: 'advances', table: 'staff_advances', cols: ['employee_id', 'date', 'amount', 'method', 'note', 'checked'], nums: ['amount'], optional: true },
  {
    key: 'payroll',
    table: 'payroll',
    cols: ['month', 'employee_id', 'rate', 'bonus', 'extra', 'paid', 'paid_date', 'paid_amount', 'note'],
    nums: ['rate', 'bonus', 'extra', 'paid_amount'],
    optional: true,
  },
  { key: 'stitches', table: 'stitch_production', cols: ['date', 'machine_id', 'shift', 'employee_id', 'design', 'stitches', 'note'], nums: ['stitches'] },
  { key: 'attendance', table: 'attendance', cols: ['date', 'employee_id', 'status', 'note'] },
  { key: 'expenses', table: 'expenses', cols: ['date', 'category', 'title', 'amount', 'notes'], nums: ['amount'], alias: { title: 'description', notes: 'note' } },
  { key: 'customers', table: 'customers', cols: ['name', 'phone', 'city', 'notes', 'opening_balance', 'opening_date'], nums: ['opening_balance'] },
  {
    key: 'orders',
    table: 'orders',
    cols: ['order_no', 'date', 'customer_id', 'design_no', 'garment', 'reference_image', 'quantity', 'rate', 'delivery_date', 'status', 'notes'],
    nums: ['quantity', 'rate'],
    alias: { design_no: 'design', reference_image: 'image', quantity: 'qty', notes: 'note' },
  },
  {
    key: 'production',
    table: 'production',
    cols: ['date', 'machine_id', 'order_id', 'quantity', 'notes'],
    nums: ['quantity'],
    alias: { quantity: 'qty', notes: 'note' },
  },
  {
    key: 'receipts',
    table: 'payments',
    cols: ['customer_id', 'order_id', 'date', 'kind', 'side', 'amount', 'method', 'reference', 'note'],
    nums: ['amount'],
  },
  { key: 'partners', table: 'floor_partners', cols: ['name', 'opening_balance', 'opening_date', 'notes', 'active'], nums: ['opening_balance'], optional: true },
  {
    key: 'exchange',
    table: 'floor_exchange',
    cols: ['partner_id', 'date', 'kind', 'item_id', 'qty', 'rate', 'amount', 'method', 'note'],
    nums: ['qty', 'rate', 'amount'],
    optional: true,
  },
  { key: 'closings', table: 'month_closings', cols: ['through_date', 'summary', 'closed_at'], optional: true },
  { key: 'archives', table: 'month_archives', cols: ['data'], optional: true },
];

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const appKey = (def: TableDef, col: string) => def.alias?.[col] ?? camel(col);

/** App record → database row (missing optional values become null so they are cleared in the database) */
export function toRow(def: TableDef, rec: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = { id: rec.id };
  for (const c of def.cols) {
    const v = rec[appKey(def, c)];
    row[c] = v === undefined ? null : v;
  }
  return row;
}

/** Database row → app record (nulls are left out, numbers are numbers) */
export function fromRow<T>(def: TableDef, row: Record<string, unknown>): T {
  const rec: Record<string, unknown> = { id: row.id };
  for (const c of def.cols) {
    let v = row[c];
    if (v === null || v === undefined) continue;
    if (def.nums?.includes(c) && typeof v === 'string') v = Number(v);
    rec[appKey(def, c)] = v;
  }
  return rec as T;
}
