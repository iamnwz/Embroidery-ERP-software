-- Orders, production and customer ledgers (lightweight, same style as the company ledgers).
-- Re-uses the tables of the first version (customers, orders, payments, production) and adds
-- what the customer ledger needs. Row Level Security on these tables is already "owner only".

-- ---------------------------------------------------------------------------
-- Customers: opening balance like companies
-- ---------------------------------------------------------------------------
alter table public.customers add column if not exists opening_balance numeric not null default 0;
alter table public.customers add column if not exists opening_date date;

-- ---------------------------------------------------------------------------
-- Orders: delivery date can be unknown; simpler status list; order numbers unique
-- (validated after the old sample rows are replaced)
-- ---------------------------------------------------------------------------
alter table public.orders alter column delivery_date drop not null;
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('Pending', 'In Production', 'Completed', 'Delivered', 'Cancelled')) not valid;
alter table public.orders drop constraint if exists orders_values_check;
alter table public.orders add constraint orders_values_check check (quantity > 0 and rate >= 0) not valid;

-- ---------------------------------------------------------------------------
-- Customer payments (received) and balance adjustments — mirror of supplier_payments.
--   CREDIT = customer owes less (payment received, discount)   DEBIT = customer owes more
-- ---------------------------------------------------------------------------
alter table public.payments add column if not exists kind text not null default 'PAYMENT';
alter table public.payments add column if not exists side text not null default 'CREDIT';
alter table public.payments add column if not exists method text;
alter table public.payments add column if not exists reference text;
alter table public.payments drop constraint if exists payments_kind_check;
alter table public.payments add constraint payments_kind_check check (kind in ('PAYMENT', 'ADJUSTMENT'));
alter table public.payments drop constraint if exists payments_side_check;
alter table public.payments add constraint payments_side_check check (side in ('DEBIT', 'CREDIT') and (kind = 'ADJUSTMENT' or side = 'CREDIT'));
alter table public.payments drop constraint if exists payments_amount_check;
alter table public.payments add constraint payments_amount_check check (amount > 0) not valid;

-- ---------------------------------------------------------------------------
-- Production: every entry belongs to a machine and an order; an order with production
-- cannot be deleted (the app asks to delete the production first)
-- ---------------------------------------------------------------------------
alter table public.production drop constraint if exists production_order_id_fkey;
alter table public.production add constraint production_order_id_fkey foreign key (order_id) references public.orders (id) on delete restrict;
alter table public.production drop constraint if exists production_rules_check;
alter table public.production add constraint production_rules_check check (machine_id is not null and order_id is not null and quantity > 0) not valid;

create index if not exists production_order_idx on public.production (order_id);
create index if not exists production_machine_date_idx on public.production (machine_id, date);
create index if not exists payments_customer_idx on public.payments (customer_id, date);
create index if not exists orders_customer_idx on public.orders (customer_id, date);
