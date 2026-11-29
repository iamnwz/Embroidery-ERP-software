-- Daily factory expenses. Re-uses the "expenses" table of the first version
-- (columns: date, title = description, category, amount, notes). Row Level Security is already
-- "owner only" on this table.

alter table public.expenses alter column title drop not null;
alter table public.expenses drop constraint if exists expenses_amount_check;
alter table public.expenses add constraint expenses_amount_check check (amount > 0) not valid;
create index if not exists expenses_date_idx on public.expenses (date);
