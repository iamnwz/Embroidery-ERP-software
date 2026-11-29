-- Replaces the sample stock items with the factory's real catalog (112 items, zero stock).
-- Run ONCE in Supabase: SQL Editor -> New query -> paste everything -> Run.
-- Removes: all old items, their Stock IN / OUT / adjustment entries and their rate-list rows.
-- Keeps: companies, company payments, machines, orders, customers, production, employees, expenses.
-- A copy of what is removed is saved in the "backup" schema (not reachable from the app).
-- Running it a second time stops with an error and changes nothing.

begin;

do $$
begin
  if exists (select 1 from public.items where id = 'seq-357-pl-3mm') then
    raise exception 'The new catalog is already loaded - nothing was changed';
  end if;
end $$;

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table backup.items_before_catalog as table public.items;
create table backup.stock_before_catalog as table public.stock;
create table backup.rates_before_catalog as table public.rates;
create table backup.categories_before_catalog as table public.categories;

delete from public.stock;
delete from public.rates;
delete from public.items;

insert into public.categories (id, name, fields, groups, unit, sort) values
  ('seq', 'SEQ', array['size', 'code', 'type', 'gaz']::text[], '{}'::text[], null, 1),
  ('zari', 'ZARI', array['name', 'description']::text[], '{}'::text[], 'Cone', 2),
  ('thread', 'THREAD', array['type', 'description', 'code']::text[], '{}'::text[], 'Cone', 3),
  ('dori', 'DORI', array['name', 'description']::text[], '{}'::text[], 'Cone', 4),
  ('parts', 'PARTS', array['group', 'name', 'description']::text[], array['Head Parts', 'Electronic', 'Device Parts', 'Bearing']::text[], 'Pcs', 5)
on conflict (id) do update set name = excluded.name, fields = excluded.fields, groups = excluded.groups, unit = excluded.unit, sort = excluded.sort;

insert into public.items (id, category_id, grp, name, size, type, code, description, gaz, unit, company_id, opening_qty, opening_rate, min_qty, notes, active) values
  ('seq-357-pl-3mm', 'seq', null, null, '3MM', 'PL', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-pl-5mm', 'seq', null, null, '5MM', 'PL', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-pl-7mm', 'seq', null, null, '7MM', 'PL', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-pl-9mm', 'seq', null, null, '9MM', 'PL', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-cup-3mm', 'seq', null, null, '3MM', 'CUP', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-cup-5mm', 'seq', null, null, '5MM', 'CUP', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-cup-7mm', 'seq', null, null, '7MM', 'CUP', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-357-cup-9mm', 'seq', null, null, '9MM', 'CUP', '357', null, null, null, null, 0, null, null, null, true),
  ('seq-322-pl-3mm', 'seq', null, null, '3MM', 'PL', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-pl-5mm', 'seq', null, null, '5MM', 'PL', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-pl-7mm', 'seq', null, null, '7MM', 'PL', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-pl-9mm', 'seq', null, null, '9MM', 'PL', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-cup-3mm', 'seq', null, null, '3MM', 'CUP', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-cup-5mm', 'seq', null, null, '5MM', 'CUP', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-cup-7mm', 'seq', null, null, '7MM', 'CUP', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-322-cup-9mm', 'seq', null, null, '9MM', 'CUP', '322', null, null, null, null, 0, null, null, null, true),
  ('seq-304-pl-3mm', 'seq', null, null, '3MM', 'PL', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-pl-5mm', 'seq', null, null, '5MM', 'PL', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-pl-7mm', 'seq', null, null, '7MM', 'PL', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-pl-9mm', 'seq', null, null, '9MM', 'PL', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-cup-3mm', 'seq', null, null, '3MM', 'CUP', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-cup-5mm', 'seq', null, null, '5MM', 'CUP', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-cup-7mm', 'seq', null, null, '7MM', 'CUP', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-304-cup-9mm', 'seq', null, null, '9MM', 'CUP', '304', null, null, null, null, 0, null, null, null, true),
  ('seq-901-pl-3mm', 'seq', null, null, '3MM', 'PL', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-pl-5mm', 'seq', null, null, '5MM', 'PL', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-pl-7mm', 'seq', null, null, '7MM', 'PL', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-pl-9mm', 'seq', null, null, '9MM', 'PL', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-cup-3mm', 'seq', null, null, '3MM', 'CUP', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-cup-5mm', 'seq', null, null, '5MM', 'CUP', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-cup-7mm', 'seq', null, null, '7MM', 'CUP', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-901-cup-9mm', 'seq', null, null, '9MM', 'CUP', '901', null, null, null, null, 0, null, null, null, true),
  ('seq-glitter-3mm', 'seq', null, null, '3MM', 'Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-glitter-5mm', 'seq', null, null, '5MM', 'Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-glitter-7mm', 'seq', null, null, '7MM', 'Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-glitter-9mm', 'seq', null, null, '9MM', 'Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-multi-pani-3mm', 'seq', null, null, '3MM', 'Multi Pani', null, null, null, null, null, 0, null, null, null, true),
  ('seq-multi-pani-5mm', 'seq', null, null, '5MM', 'Multi Pani', null, null, null, null, null, 0, null, null, null, true),
  ('seq-multi-pani-7mm', 'seq', null, null, '7MM', 'Multi Pani', null, null, null, null, null, 0, null, null, null, true),
  ('seq-multi-pani-9mm', 'seq', null, null, '9MM', 'Multi Pani', null, null, null, null, null, 0, null, null, null, true),
  ('seq-sil-glitter-3mm', 'seq', null, null, '3MM', 'Sil Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-sil-glitter-5mm', 'seq', null, null, '5MM', 'Sil Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-sil-glitter-7mm', 'seq', null, null, '7MM', 'Sil Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-sil-glitter-9mm', 'seq', null, null, '9MM', 'Sil Glitter', null, null, null, null, null, 0, null, null, null, true),
  ('seq-color-3mm', 'seq', null, null, '3MM', 'Color', null, null, null, null, null, 0, null, null, null, true),
  ('seq-color-5mm', 'seq', null, null, '5MM', 'Color', null, null, null, null, null, 0, null, null, null, true),
  ('seq-color-7mm', 'seq', null, null, '7MM', 'Color', null, null, null, null, null, 0, null, null, null, true),
  ('seq-color-9mm', 'seq', null, null, '9MM', 'Color', null, null, null, null, null, 0, null, null, null, true),
  ('zari-7602', 'zari', null, '7602', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('zari-7625', 'zari', null, '7625', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('zari-1128', 'zari', null, '1128', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('zari-1502', 'zari', null, '1502', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('zari-1507', 'zari', null, '1507', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('zari-zebra', 'zari', null, 'Zebra', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('thread-nylon', 'thread', null, null, null, 'Nylon', null, null, null, 'Cone', null, 0, null, null, null, true),
  ('thread-bobbin', 'thread', null, null, null, 'Bobbin', null, null, null, 'Cone', null, 0, null, null, null, true),
  ('thread-fusing', 'thread', null, null, null, 'Fusing', null, null, null, 'Cone', null, 0, null, null, null, true),
  ('thread-polyester', 'thread', null, null, null, 'Polyester', null, null, null, 'Cone', null, 0, null, null, null, true),
  ('thread-viscose', 'thread', null, null, null, 'Viscose', null, null, null, 'Cone', null, 0, null, null, null, true),
  ('dori-batla', 'dori', null, 'Batla', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('dori-matching', 'dori', null, 'Matching', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('dori-white-gold', 'dori', null, 'White-Gold', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('dori-jhilmil', 'dori', null, 'Jhilmil', null, null, null, null, null, 'Cone', null, 0, null, null, null, true),
  ('parts-head-parts-driving-lever-m2', 'parts', 'Head Parts', 'Driving Lever M2', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-driving-lever-m1', 'parts', 'Head Parts', 'Driving Lever M1', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-pin-driving-lever', 'parts', 'Head Parts', 'Pin Driving Lever', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-pin-connector', 'parts', 'Head Parts', 'Pin Connector', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-half-gear', 'parts', 'Head Parts', 'Half Gear', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-full-gear', 'parts', 'Head Parts', 'Full Gear', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-sound-lever-m1', 'parts', 'Head Parts', 'Sound Lever M1', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-sound-lever-m2', 'parts', 'Head Parts', 'Sound Lever M2', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-sound-cam-m2', 'parts', 'Head Parts', 'Sound Cam M2', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-main-cam', 'parts', 'Head Parts', 'Main Cam', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-bom-cam', 'parts', 'Head Parts', 'Bom Cam', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-jump-solenoid', 'parts', 'Head Parts', 'Jump Solenoid', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-jump-motor', 'parts', 'Head Parts', 'Jump Motor', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-sound-gutka', 'parts', 'Head Parts', 'Sound Gutka', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-wiper', 'parts', 'Head Parts', 'Wiper', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-head-jali', 'parts', 'Head Parts', 'Head Jali', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-velcro-walkrow', 'parts', 'Head Parts', 'Velcro (Walkrow)', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-nozzle', 'parts', 'Head Parts', 'Nozzle', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-gutka-rubber-f9', 'parts', 'Head Parts', 'Gutka Rubber F9', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-driving-lever-bearing', 'parts', 'Head Parts', 'Driving Lever Bearing', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-bearing-pantograph', 'parts', 'Head Parts', 'Bearing Pantograph', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-head-parts-pantograph-clip', 'parts', 'Head Parts', 'Pantograph Clip', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-signal-card', 'parts', 'Electronic', 'Signal Card', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-head-p-c-card-shaheen', 'parts', 'Electronic', 'Head P.C Card (Shaheen)', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-head-p-c-card-greet', 'parts', 'Electronic', 'Head P.C Card (Greet)', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-head-p-c-card-m5', 'parts', 'Electronic', 'Head P.C Card (M5)', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-sequence-card', 'parts', 'Electronic', 'Sequence Card', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-sequence-card-v1', 'parts', 'Electronic', 'Sequence Card (V1)', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-dori-jesilic-card', 'parts', 'Electronic', 'Dori Jesilic Card', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-dori-dahao-card', 'parts', 'Electronic', 'Dori Dahao Card', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-dori-dahao-card-4-0', 'parts', 'Electronic', 'Dori Dahao Card (4.0)', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-dori-lever-card', 'parts', 'Electronic', 'Dori Lever Card', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-cutter-card', 'parts', 'Electronic', 'Cutter Card', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-dori-device-r1', 'parts', 'Electronic', 'Dori Device R1', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-dori-device-l9', 'parts', 'Electronic', 'Dori Device L9', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-cutter-sensor-card-m2', 'parts', 'Electronic', 'Cutter Sensor Card M2', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-electronic-cutter-sensor', 'parts', 'Electronic', 'Cutter Sensor', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-device-parts-twin-cutter-l', 'parts', 'Device Parts', 'Twin Cutter L', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-device-parts-twin-cutter-r', 'parts', 'Device Parts', 'Twin Cutter R', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-device-parts-twin-cutter-bara-l', 'parts', 'Device Parts', 'Twin Cutter Bara L', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-device-parts-twin-cutter-bara-r', 'parts', 'Device Parts', 'Twin Cutter Bara R', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-device-parts-fork-l', 'parts', 'Device Parts', 'Fork L', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-device-parts-fork-r', 'parts', 'Device Parts', 'Fork R', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-bearing-635', 'parts', 'Bearing', '635', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-bearing-627', 'parts', 'Bearing', '627', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-bearing-628', 'parts', 'Bearing', '628', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-bearing-6005-great-bom', 'parts', 'Bearing', '6005 Great Bom', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-bearing-u-shaheen', 'parts', 'Bearing', 'U-Shaheen', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true),
  ('parts-bearing-u-great', 'parts', 'Bearing', 'U-Great', null, null, null, null, null, 'Pcs', null, 0, null, null, null, true);

commit;

select c.name as category, count(i.id) as items, coalesce(sum(i.opening_qty), 0) as opening_qty
from public.categories c left join public.items i on i.category_id = c.id
group by c.id, c.name, c.sort order by c.sort;
