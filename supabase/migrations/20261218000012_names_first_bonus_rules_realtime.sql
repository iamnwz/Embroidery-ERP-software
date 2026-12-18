-- Three small, safe changes. No row is changed or deleted; no data is loaded.
--
-- 1. Advances sheet: a line can be typed name-first and get its amount later, so an advance line
--    may hold 0 until the ADV is typed. Every existing line (all above 0) still passes the check.
-- 2. Operator bonus rules: an optional list per person, e.g. [{"min":400000,"bonus":100},
--    {"min":500000,"bonus":150}]. Each shift earns the bonus of the highest rule it reaches.
--    NULL = the usual rule (4 lakh → Rs 100), so every current operator's pay stays the same.
--    An empty list [] = no stitch bonus.
-- 3. Live updates between laptop and phone: the app tables are added to Supabase Realtime.
--    Row level security still applies: only the signed-in owner receives changes.

alter table public.staff_advances drop constraint if exists staff_advances_amount_check;
alter table public.staff_advances add constraint staff_advances_amount_check check (amount >= 0);

alter table public.employees add column if not exists bonus_rules jsonb;
alter table public.employees drop constraint if exists employees_bonus_rules_check;
alter table public.employees add constraint employees_bonus_rules_check check (bonus_rules is null or jsonb_typeof(bonus_rules) = 'array');

do $$
declare t text;
begin
  foreach t in array array['settings','categories','suppliers','machines','items','rates','stock','supplier_payments',
    'employees','staff_advances','payroll','stitch_production','attendance','expenses','customers','orders',
    'production','payments','floor_partners','floor_exchange','month_closings']
  loop
    if to_regclass('public.' || t) is not null and not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
