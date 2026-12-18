# Embroidery Factory Manager

A simple app for keeping an embroidery factory's records. Each page works like a clean Excel sheet: every table has row numbers and a total row, you can search it, and you click a row to edit it.

The main idea: **enter a record once, and the software does the calculating** (stock balances, customer and supplier balances, monthly hisab).

It is for one owner (admin) only. There are no logins and no user roles.

## How to run it

You need Node.js 18 or later.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

## Database (Supabase)

All records are stored in Supabase (PostgreSQL), not in the browser.

- **Environment variables:** copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. These are public values. Never put a secret or `service_role` key in the app. `.env` is git-ignored.
- **Schema:** the tables and security rules are in `supabase/migrations/`. Apply them with `supabase db push` or the SQL editor.
- **One owner account:** the first person to open the app creates the owner login. After that, the database refuses any other sign-up. Every table uses Row Level Security, so only the logged-in owner can read or write. The publishable key on its own can do nothing except check whether an owner exists.
- **Locked out of the owner account?** Delete the user in Supabase → Authentication → Users. The app will then show "Create owner account" again. The records stay.
- **How saving works:** after login, `src/store/cloud.ts` loads every table into memory. It then saves each change automatically: only the changed records are sent, in the right order, with automatic retry. The sidebar shows "All changes saved", "Saving…" or "Not saved — retrying".

## What it calculates automatically

| What | How |
|---|---|
| Order | Quantity × Rate = Total. Total − Advance − later payments = Balance |
| Stock | Opening + IN − OUT = Balance. Purchases are added as IN automatically. Items at or below their "low stock alert" level are marked **Low**. |
| Customer balance | All orders (except cancelled) − all money received |
| Supplier remaining | All purchases − all payments |
| Salary | Monthly salary + Bonus − Advance − Deduction = Payable |
| Monthly hisab | Sales − (Purchases + Salaries + Expenses) = Profit / Loss (in Monthly Profit and in the yearly Excel file) |

The V1 hisab rules are in `monthHisab()` in `src/store/selectors.ts`:

- **Sales** is the value of orders booked in the month, by order date.
- **Spending** is the full value of material purchases, plus salaries from the salary sheet, plus other expenses.

Both rules are kept simple on purpose, so they are easy to change once the owner confirms them.

## Yearly Excel file (the history book)

Open it from **Yearly Excel** in the menu, from the Dashboard, from Reports, or from Settings & backup. Choose a year (or every month) and download one `.xlsx` file, named like `Yearly-Record-2026_<Factory>.xlsx`.

- A **Summary** tab comes first, with every month side by side: billing, machine material, daily expenses, salaries, profit, and the stock value, payable and receivable at each month end. Click a month name to open its tab.
- Then there is **one tab per month** (`Nov 26`, `Dec 26`, `Jan 27` …). Each month's whole record is on that one sheet, from top to bottom:
  1. Monthly profit summary and month-end position
  2. Stock & inventory movement: stock statement (opening, IN, OUT, returned, adjusted, closing, value), Stock IN, Stock OUT with cost, machine-wise usage, stock corrections
  3. Companies / suppliers: balances, and bills and payments
  4. Customers & orders: orders booked, production by order and machine, customer accounts, payments received
  5. Staff payroll & advances: the pay sheet, advances given, stitch production by machine
  6. Daily expenses: by category, and every expense
  7. Exchange (only when used), one block per partner: balance on the 1st, material sent / received and cash settled that month, every entry with its running balance, and the balance on the last day. It is kept apart and is never part of profit.

Totals use `SUM` formulas, and calculated columns are real formulas, so the file still adds up if a number is changed in Excel. Pages print landscape on A4.

**Closed months stay complete.** "Start new month" clears that month's Stock IN / OUT and company payments from the working screens, so they fold into the opening stock and balances. Before clearing, it copies every one of those rows into `month_archives` in the same database step. The yearly file puts them back, so a closed month can be downloaded again in full at any time. Start new month also asks you to save the year's file first, as an extra copy.

The code is in `src/lib/yearExport.ts` (the workbook), `src/lib/history.ts` (closed months put back together) and `src/lib/monthClose.ts` (Start new month). The Excel library loads only when a file is made.

## Exchange (two-way lending with partners)

**Companies → Exchange** is a separate khata for each partner you lend material to and borrow material from: another floor, a relative's unit or a friendly company. It also records cash settled with them.

- **Partners:** every partner is a card at the top showing its balance ("Owes us Rs …", "We owe Rs …" or "Settled"). Tap a card to open its khata. **+ Add partner** is always the last card. With two or more partners, the line above the cards shows the totals: how much partners owe us in all, and how much we owe in all. A partner you no longer use can be hidden with **Edit partner → In use**.
- **Send material / Receive material:** in the entry form, choose the partner, pick an inventory item, and enter the quantity and a **rate typed for that entry**. Sending takes the quantity out of stock; receiving adds it. The rate only values the line; it does not change the rate list or purchase rates.
- **Cash settle:** cash we paid them or cash they gave us.
- **Net balance** for the chosen partner: "RAZA owes us", "We owe RAZA" or "All settled", with the totals sent, received, paid and got. Below it is the date-wise history with a running balance. Filter it by month or material / cash, or download it as Excel.
- **Kept apart:** these lines are **not** in Monthly Profit, expenses, supplier payables or customer billing. They change stock only. In Inventory they appear under "Other"; in an item's record they show as EXCHANGE IN / EXCHANGE OUT; and stock reports have an "Exchange ±" column.
- **Start new month** leaves them as they are, like stock corrections, so stock and the balances never change. Entries in a closed month are locked. **Factory reset** clears them.
- **Database:** tables `floor_partners` and `floor_exchange` (`supabase/migrations/20261211000010_floor_exchange.sql`). The table names are from the first version; they hold every exchange partner. Code: `src/store/exchange.ts`, `src/components/ExchangeView.tsx`, `src/components/exchangeForms.tsx`.

## On a phone

The app works on a phone held upright:

- A tab bar at the bottom holds Home, Inventory, Stock, Orders and Staff. **More** opens the full menu.
- Tables become cards: the item or name is on top, and each column shows as a small label with its value.
- Forms and popups fill the screen, with Save and Cancel always at the bottom.
- Fields use 16px text, so the phone does not zoom in while you type.
- **Pull down** at the top of any page to load the latest data from the database. There is no need to close and reopen the app.

On a computer the layout is unchanged.

**Staying in step across devices:** changes made on one device (say the laptop) appear on the others within a moment while the app is open (Supabase Realtime). Coming back to the app, by switching tabs, unlocking the phone or getting the internet back, also loads everything fresh. Edits on this device that are not saved yet are never overwritten by what comes in.

## Staff & pay

The Staff page is laid out like the factory's Excel sheet. It has five tabs:

1. **Production**: pick a machine (1ST, 2ND …). Dates 1 to 30/31 run down the page, with Day and Night side by side (operator + stitches in thousands). Type `445` and press Enter to go to the next date. Each cell saves by itself, and clearing a cell deletes that entry. Empty rows suggest the operator from the day before, shown in grey. Below the sheet, each operator's card shows what they have earned so far and what is still to pay, which helps when someone asks for an advance mid-month. **All machines** shows the whole month for every machine and shift.
2. **Attendance**: people down the side, dates across. Tap a box to change it: P → X (absent) → Off (paid) → L (late) → empty. The keys P, X, O and L also work. Tap a date at the top to mark everyone not yet marked as Present.
3. **Month pay**: one table per pay type (operators, helpers & cropping, fixed salary). It shows work, rate, bonus, pay, advances, anything owed from before, and **To pay**. Tick **Paid** when the money is handed over. Click a name to see how the pay was worked out or to change this month's rate or bonus. **Show every column** brings back the full salary-sheet columns.
4. **Advances**: the month's advance register, line by line like the Excel sheet: **#**, **Name**, **ADV**, date, note and a ✓ tick box. Lines stay in the order they were typed.
   - **Name** is a dropdown of the Staff list, like the operator box in Production. Click it (or type a letter, or press Space) to open it, use ↑ ↓ to move and press **Enter** to pick; the list closes. Picking a name on the blank bottom row starts a new line.
   - **Enter always goes down one row in the same column**, never sideways: Name → next Name, ADV → next ADV, Note → next Note. Enter on a closed Name box never reopens it.
   - You can type a whole column of names first and the ADV amounts later. A name without ADV is saved straight away with ADV 0, so it shows on the laptop and the phone alike. It is marked in yellow ("waiting for ADV") and counts as Rs 0 in Month pay until the amount is typed. Use the bin to remove a line.
   - The same person can have many lines. The tick (checked / settled) is only a mark; it never changes the pay. At the top are the month's total, checked and not checked. Below the sheet is the total per person; click it to open that person's month pay. Every saved line comes off that person's pay in Month pay, and is listed in the yearly Excel (part 5, "Advances given", with the tick).
5. **Staff list**: add people and set how they are paid. Click a name to see their month, edit details, give an advance or open their month pay.
   - **Stitch bonus per shift** (operators only, in Add person / Edit details): one line per rule, *Min stitches per shift* and *Bonus (Rs)*, any numbers you like (e.g. 3,00,000 → 70, 4,50,000 → 100, 5,00,000 → 150). **+ Add rule** adds a tier and ✕ removes one. Each shift earns only the highest rule it reaches, so a 5.2 lakh shift gets 150 rather than 70 + 100 + 150. Take every rule away and the person gets no stitch bonus. Operators who were never edited keep the usual rule, 4 lakh → Rs 100. The Staff list shows each operator's rules under the rate.

**Enter one day** (top right) puts every machine, attendance and any advances given that day on one screen.

The pay rules:

- Stitch pay plus the operator's own stitch bonus for every shift (usual rule: Rs 100 for a shift of 4 lakh or more). Month pay shows the working, e.g. *6 shifts ≥ 4 lakh × 100 + 2 shifts ≥ 5 lakh × 150*. A bonus typed for one month in Month pay still replaces the automatic one.
- Paid off days count as days worked; absent days are not paid.
- Advances come off the same month's pay, and a minus carries into the next month.

## Finding things

- **Search anything** (top of the menu, or press Ctrl+K) finds orders, designs, stock items, customers, suppliers, employees, expenses and production. Clicking a result opens that record.
- Every word you type must match, so `seq 301`, `noor 120` or `zari gold` find the right row.
- When entering stock or a purchase, type part of the item's name, type or code and pick it from the list. The list shows how much is in stock.

## Pages

| Page | What it holds |
|---|---|
| Dashboard | Day-to-day view: quick entry buttons, six key figures, deliveries due, low stock, today's production, recent expenses, and who owes what (customers) and what we owe (suppliers) |
| Orders | Order No, Date, Customer, Design, Garment, Pic, Qty, Rate, Total, Advance, Balance, Delivery, Status |
| Production | Date, Machine, Design, Operator, Produced, with totals by machine and by operator |
| Inventory | Tabs for All, SEQ, ZARI, THREAD, FABRIC, PARTS and Low stock. Columns: Opening, IN, OUT, Balance, Rate, Amount. Click an item to see its full IN / OUT / BALANCE record. |
| Purchases | One row per item bought, which goes into stock automatically. The Suppliers tab shows Amount, Paid and Remaining, plus each supplier's khata. |
| Companies | **Suppliers**: each company's payable and ledger. **Exchange**: material sent to / received from partners (other floors, relatives' units, friendly companies), cash settled, and each partner's net balance (outside profit). |
| Customers | Total billed, Received and Balance, plus each customer's khata |
| Staff & pay | **Production**: one machine at a time, dates 1–31, Day and Night side by side. **Attendance**: a month grid with tap-to-change P / X / Off / L boxes. **Month pay**: who gets how much, with a Paid tick per person and that month's advances below. **Staff list**: names, work, pay rates, and each person's month. |
| Expenses | Date, Expense, Category, Amount, Notes |
| Reports | Monthly hisab, daily sales, expenses, customer and supplier balances, current stock, low stock, stock movement, day-by-day production, salaries, orders and purchases. Each one can be printed or saved as a single CSV. |
| Settings & backup | Factory name, backup and restore, reset the sample data, clear all data |

## Code

- React, TypeScript and Vite, with Supabase (PostgreSQL + Auth) as the database.
- `src/types.ts`: record types
- `src/config.ts`: lists you can edit (statuses, garments, inventory categories, designations, expense categories)
- `src/store/store.ts`: data storage. This is the only file to change if the records move to a database later.
- `src/store/selectors.ts`: every calculation (balances, stock, monthly hisab, khata)
- `src/data/seed.ts`: sample data
- `src/components/GlobalSearch.tsx`: the "Search anything" box
- `src/components/ItemPicker.tsx`: the type-to-find stock item picker
- `src/components/ui/index.tsx`: the shared `Sheet` table and other basic UI parts
- `src/components/forms.tsx`: the entry forms
