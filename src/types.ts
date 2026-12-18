// Data records of the app: stock (items, movements, companies, rates, machines) and
// a light order book (customers, orders, production, customer payments), and machine operators
// (daily stitch production per machine + shift, attendance — no salary rules yet).

export type ID = string;

/** Item fields a category can use. Not every category uses every field. */
export type FieldKey = 'group' | 'name' | 'size' | 'type' | 'code' | 'description' | 'gaz';

export interface Category {
  id: ID;
  name: string; // SEQ, ZARI, THREAD, PARTS …
  fields: FieldKey[]; // in display order
  groups: string[]; // optional sections (PARTS: HEAD PART, ELECTRONICS …)
  unit?: string; // default unit for new items
  sort: number;
}

export interface Item {
  id: ID;
  categoryId: ID;
  group?: string;
  name?: string;
  size?: string;
  type?: string;
  code?: string;
  description?: string;
  gaz?: string;
  unit?: string;
  companyId?: ID; // usual company for this item
  openingQty: number; // stock already in hand when the item was set up
  openingRate?: number; // rate of that opening stock
  minQty?: number; // low-stock alert level
  notes?: string;
  active: boolean;
}

export interface Company {
  id: ID;
  name: string;
  phone?: string;
  city?: string;
  notes?: string;
  openingBalance: number; // amount already payable when the account was set up
  openingDate?: string;
}

export interface Machine {
  id: ID;
  name: string; // 1ST, 2ND …
  active: boolean;
}

/**
 * One stock movement. This single record drives the stock balance, the item history,
 * machine usage and (for IN / RETURN) the company ledger.
 *   IN     received from a company   (+qty, ledger CREDIT qty × rate)
 *   OUT    issued to a machine       (−qty, no money effect)
 *   RETURN returned to a company     (−qty, ledger DEBIT qty × rate)
 *   ADJ    stock correction          (± qty, no money effect)
 */
export type MoveKind = 'IN' | 'OUT' | 'RETURN' | 'ADJ';

export interface Move {
  id: ID;
  date: string; // YYYY-MM-DD
  kind: MoveKind;
  itemId: ID;
  qty: number; // positive; for ADJ it is signed (+ adds stock, − removes)
  companyId?: ID; // IN / RETURN
  billNo?: string; // IN / RETURN
  rate?: number; // IN / RETURN — the rate actually used (kept even if the rate list changes)
  machineId?: ID; // OUT
  note?: string;
}

/** Company ledger entries that are not stock movements. */
export interface CompanyEntry {
  id: ID;
  companyId: ID;
  date: string;
  kind: 'PAYMENT' | 'ADJUSTMENT';
  side: 'DEBIT' | 'CREDIT'; // payments are always DEBIT
  amount: number; // positive
  method?: string; // Cash, Online, Cheque …
  reference?: string; // transaction id / cheque no.
  note?: string;
}

/** One rate on the rate list. A change of rate = a new row with a later effective date. */
export interface Rate {
  id: ID;
  itemId: ID;
  companyId?: ID; // empty = any company
  rate: number;
  effectiveDate: string;
  gaz?: string;
  note?: string;
}

/* ======================= Orders ======================= */

export interface Customer {
  id: ID;
  name: string;
  phone?: string;
  city?: string;
  notes?: string;
  openingBalance: number; // amount the customer already owed when the account was set up
  openingDate?: string;
}

export type OrderStatus = 'Pending' | 'In Production' | 'Completed' | 'Delivered' | 'Cancelled';

/** A customer order. Its total (qty × rate) is billed to the customer's ledger on the order date
 *  (cancelled orders are not billed). */
export interface Order {
  id: ID;
  orderNo: string;
  date: string;
  customerId: ID;
  design: string; // design # / name
  garment?: string;
  image?: string; // reference image (small JPEG data URL)
  qty: number;
  rate: number;
  deliveryDate?: string;
  status: OrderStatus;
  note?: string;
}

/** Pieces produced on one machine for one order on one day. */
export interface Production {
  id: ID;
  date: string;
  machineId: ID;
  orderId: ID;
  qty: number;
  note?: string;
}

/** Customer ledger entries besides orders.
 *  CREDIT = customer owes less (payment received, discount) · DEBIT = customer owes more. */
export interface Receipt {
  id: ID;
  customerId: ID;
  orderId?: ID;
  date: string;
  kind: 'PAYMENT' | 'ADJUSTMENT';
  side: 'DEBIT' | 'CREDIT'; // payments are always CREDIT
  amount: number;
  method?: string;
  reference?: string;
  note?: string;
}

/* ======================= Employees ======================= */

export type Shift = 'DAY' | 'NIGHT';

/** How a person is paid:
 *   STITCH  operators — stitches ÷ 100,000 × rate per lakh (+ a bonus per shift, by the operator's bonus rules)
 *   DAILY   helpers / croppers — (present + paid off days) × rate per day
 *   FIXED   fixed monthly salary */
export type PayType = 'STITCH' | 'DAILY' | 'FIXED';

export interface Employee {
  id: ID;
  name: string;
  role?: string; // Operator, Helper …
  phone?: string;
  machineId?: ID; // usual machine
  shift?: Shift; // usual shift
  joinDate?: string;
  active: boolean;
  notes?: string;
  payType?: PayType;
  payRate?: number; // Rs per lakh stitches / per day / per month (the usual rate; each month keeps its own)
  /** Operators: stitch bonus per shift. Each shift earns the bonus of the highest rule it reaches.
   *  Not set = the usual rule (4 lakh → Rs 100); an empty list = no stitch bonus. */
  bonusRules?: BonusRule[];
}

/** A shift of at least `min` stitches earns `bonus` rupees (only the highest rule reached counts) */
export interface BonusRule {
  min: number;
  bonus: number;
}

/** Stitches made on one machine in one shift on one day (one row of the PRODUCTION sheet).
 *  The id is built from date + machine + shift, so a slot can never be entered twice. */
export interface StitchEntry {
  id: ID;
  date: string;
  machineId: ID;
  shift: Shift;
  employeeId?: ID; // operator; empty = ran with no operator (the "X" shifts): stitches count, no stitch wages
  design?: string; // design / code running
  stitches: number; // full number, e.g. 445000
  note?: string;
}

/** PRESENT and LATE are days worked. OFF = approved day off, paid. LEAVE = absent, not paid. */
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'OFF' | 'LEAVE';

/** One attendance mark per employee per day (id = date + employee). */
export interface Attendance {
  id: ID;
  date: string;
  employeeId: ID;
  status: AttendanceStatus;
  note?: string;
}

/** Money given to a worker before salary day. Deducted from that month's pay. */
export interface Advance {
  id: ID;
  employeeId: ID;
  date: string;
  amount: number;
  method?: string;
  note?: string;
  /** ticked on the Advances sheet (checked / settled), like the tick box of the Excel register */
  checked?: boolean;
}

/** One person's pay for one month (id = pay-YYYY-MM-employee). Days, stitches and advances are
 *  counted from the records; only what has to be typed is kept here. */
export interface PayrollEntry {
  id: ID;
  month: string; // YYYY-MM
  employeeId: ID;
  rate?: number; // rate used this month (empty = the employee's usual rate)
  bonus?: number; // operators: empty = automatic (the operator's bonus rules, per shift)
  extra?: number; // extra bonus (E-B / Bonus-2)
  paid: boolean;
  paidDate?: string;
  paidAmount?: number; // net amount when it was marked paid
  note?: string;
}

/* ======================= Expenses ======================= */

/** A daily factory expense (diesel, electricity, mechanic ...). Material used on machines is NOT
 *  entered here - it is counted from Stock OUT. */
export interface Expense {
  id: ID;
  date: string;
  category: string;
  description?: string;
  amount: number;
  note?: string;
}

/* ======================= Month-end ======================= */

/** What the app keeps about a closed month after its detail rows were cleared. */
export interface ClosingSummary {
  /** material & parts used per machine (Rs) - keeps Monthly Profit and Expenses right for closed months */
  materials: { total: number; byMachine: Record<string, number>; byMachineCategory: Record<string, Record<string, number>>; unpriced: number };
  /** last purchase rate of each item bought that month - still used to cost stock after the purchases are cleared */
  lastRates: Record<string, number>;
  /** how many rows were cleared */
  cleared: { stock: number; entries: number };
  /** figures carried into the next month (for the record) */
  carried?: { stockValue: number; payable: number };
}

/** One closed month (id = 'YYYY-MM'). Written only by "Start new month". */
export interface Closing {
  id: ID;
  throughDate: string;
  summary: ClosingSummary;
  closedAt?: string;
}

/** Every detail row of a closed month, kept in the database so the yearly Excel file can always be
 *  made again after "Start new month" cleared those rows from the working data (id = 'YYYY-MM'). */
export interface ArchiveData {
  v: 1;
  moves: Move[]; // Stock IN / OUT / returns of the month
  entries: CompanyEntry[]; // company payments / adjustments of the month
  /** opening stock and company balances as they were before this close (only on the last month closed together) */
  items?: { id: ID; old: number }[];
  companies?: { id: ID; old: number; oldDate?: string }[];
  /** the items and companies these rows refer to, as they were (in case one is deleted later) */
  snap: { items: Item[]; companies: Company[] };
}

export interface MonthArchive {
  id: ID;
  data: ArchiveData;
}

export interface Settings {
  factoryName: string;
  isSample: boolean;
}

/* ======================= Exchange (two-way material lending with partners) ======================= */

/** A partner (another floor, a relative's unit, a friendly company) we lend material to and borrow from. */
export interface ExchangePartner {
  id: ID;
  name: string;
  openingBalance: number; // + they owed us, − we owed them, when the account was started
  openingDate?: string;
  notes?: string;
  active: boolean;
}

/**
 * One line of the exchange khata. Material lines move stock; no line touches profit,
 * expenses, company payables or customer billing.
 *   SENT      material sent to them      (−qty stock, they owe us qty × rate)
 *   RECEIVED  material received from them (+qty stock, we owe them qty × rate)
 *   PAID      cash we paid them           (they owe us more / we owe less)
 *   GOT       cash we got from them       (they owe us less / we owe more)
 */
export type ExchangeKind = 'SENT' | 'RECEIVED' | 'PAID' | 'GOT';

export interface ExchangeEntry {
  id: ID;
  partnerId: ID;
  date: string;
  kind: ExchangeKind;
  itemId?: ID; // SENT / RECEIVED
  qty?: number; // SENT / RECEIVED, positive
  rate?: number; // SENT / RECEIVED, typed per entry
  amount?: number; // PAID / GOT
  method?: string; // PAID / GOT: Cash, Online …
  note?: string;
}

export interface DB {
  settings: Settings;
  categories: Category[];
  companies: Company[];
  machines: Machine[];
  items: Item[];
  rates: Rate[];
  moves: Move[];
  entries: CompanyEntry[];
  customers: Customer[];
  orders: Order[];
  production: Production[];
  receipts: Receipt[];
  employees: Employee[];
  stitches: StitchEntry[];
  attendance: Attendance[];
  advances: Advance[];
  payroll: PayrollEntry[];
  expenses: Expense[];
  closings: Closing[];
  archives: MonthArchive[];
  partners: ExchangePartner[];
  exchange: ExchangeEntry[];
}
