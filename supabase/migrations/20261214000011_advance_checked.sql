-- Advances sheet (Staff → Advances): a tick box on each advance line, like the client's Excel register.
--
-- ADDITIVE ONLY: one new nullable column on staff_advances. No row is changed or deleted, and no
-- other table or function is touched. NULL / false = not ticked. Month pay is not affected by it.

alter table public.staff_advances add column if not exists checked boolean default false;

notify pgrst, 'reload schema';
