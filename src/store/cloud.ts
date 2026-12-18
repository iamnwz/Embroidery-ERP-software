// Supabase persistence for the whole app.
//
// Reading: after login, every table is loaded once into the in-memory store.
// Writing: the store is watched; whenever a page saves something, only the records that
// were added / changed / deleted are sent to Supabase. Quick edits are combined, saves happen
// in order (parents before children), and failed saves are retried automatically.
//
// Staying fresh on every device: pull down on the phone, or come back to the app, and everything is
// loaded again; while the app is open, changes made on another device arrive live (Supabase Realtime).
// Edits on this device that are not saved yet always win over what comes in.

import { create } from 'zustand';
import type { DB } from '../types';
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { TABLES, fromRow, toRow, type Collection, type TableDef } from './dbSchema';
import { useStore } from './store';
import { notify } from '../components/ui/toast';

/* ---------- save status (shown in the sidebar) ---------- */
export type SaveState = 'saved' | 'saving' | 'error';
export const useSaveStatus = create<{ state: SaveState; pending: number; message?: string }>(() => ({ state: 'saved', pending: 0 }));

const sb = () => {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
};

/* ---------- loading ---------- */
const PAGE = 1000;

async function fetchAll(table: string, optional = false): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb().from(table).select('*').order('pos', { ascending: true }).range(from, from + PAGE - 1);
    if (error && optional && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message))) return [];
    if (error) throw error;
    out.push(...(data as Record<string, unknown>[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function loadAll(): Promise<DB> {
  const [settingsRes, ...rows] = await Promise.all([
    sb().from('settings').select('factory_name, is_sample').eq('id', 1).maybeSingle(),
    ...TABLES.map((d) => fetchAll(d.table, d.optional)),
  ]);
  if (settingsRes.error) throw settingsRes.error;
  const db = {
    settings: { factoryName: (settingsRes.data?.factory_name as string) ?? 'My Embroidery Factory', isSample: Boolean(settingsRes.data?.is_sample) },
  } as DB;
  TABLES.forEach((def, i) => {
    (db as unknown as Record<string, unknown[]>)[def.key] = rows[i].map((r) => fromRow(def, r));
  });
  return db;
}

/* ---------- pending changes ---------- */
const upserts = new Map<Collection, Map<string, Record<string, unknown>>>();
const deletes = new Map<Collection, Set<string>>();
let settingsPending: DB['settings'] | null = null;
/** ids that exist (or are being written) in the database — a record added and removed before saving is never sent */
const known = new Map<Collection, Set<string>>();

const bucket = <V>(m: Map<Collection, V>, k: Collection, make: () => V) => m.get(k) ?? (m.set(k, make()), m.get(k)!);
const pendingCount = () =>
  [...upserts.values()].reduce((s, m) => s + m.size, 0) + [...deletes.values()].reduce((s, m) => s + m.size, 0) + (settingsPending !== null ? 1 : 0);

function queueUpsert(k: Collection, rec: Record<string, unknown>) {
  deletes.get(k)?.delete(rec.id as string);
  bucket(upserts, k, () => new Map()).set(rec.id as string, rec);
}
function queueDelete(k: Collection, id: string) {
  upserts.get(k)?.delete(id);
  if (known.get(k)?.has(id)) bucket(deletes, k, () => new Set()).add(id);
}

/** Compare two versions of the store and queue only what changed */
function diff(next: DB, prev: DB) {
  if (next.settings !== prev.settings && (next.settings.factoryName !== prev.settings.factoryName || next.settings.isSample !== prev.settings.isSample)) settingsPending = next.settings;
  for (const def of TABLES) {
    const a = prev[def.key] as unknown as Record<string, unknown>[];
    const b = next[def.key] as unknown as Record<string, unknown>[];
    if (a === b) continue;
    const old = new Map(a.map((r) => [r.id as string, r]));
    const seen = new Set<string>();
    for (const r of b) {
      const id = r.id as string;
      seen.add(id);
      if (old.get(id) !== r) queueUpsert(def.key, r);
    }
    for (const id of old.keys()) if (!seen.has(id)) queueDelete(def.key, id);
  }
}

/* ---------- sending ---------- */
const CHUNK = 500;
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let failures = 0;
/** what is being sent right now (an older copy coming back from the database must not undo it) */
let inflight = new Map<Collection, Set<string>>();

function schedule(delay = 400) {
  useSaveStatus.setState({ state: useSaveStatus.getState().state === 'error' ? 'error' : 'saving', pending: pendingCount() });
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, delay);
}

async function sendUpserts(def: TableDef, recs: Record<string, unknown>[]) {
  for (let i = 0; i < recs.length; i += CHUNK) {
    const rows = recs.slice(i, i + CHUNK).map((r) => toRow(def, r));
    const { error } = await sb().from(def.table).upsert(rows, { onConflict: 'id' });
    if (error) throw error;
  }
}
async function sendDeletes(def: TableDef, ids: string[]) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await sb().from(def.table).delete().in('id', ids.slice(i, i + 200));
    if (error) throw error;
  }
}

/** Send everything that is waiting. Returns true when all is saved. */
export async function flush(): Promise<boolean> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (running) return false;
  if (!pendingCount()) {
    useSaveStatus.setState({ state: 'saved', pending: 0, message: undefined });
    return true;
  }
  running = true;
  // take a snapshot; anything edited while we send stays queued for the next round
  const up = new Map([...upserts].map(([k, m]) => [k, new Map(m)]));
  const del = new Map([...deletes].map(([k, s]) => [k, new Set(s)]));
  const st = settingsPending;
  upserts.clear();
  deletes.clear();
  settingsPending = null;
  inflight = new Map([...[...up].map(([k, m]) => [k, new Set(m.keys())] as const), ...[...del].map(([k, d]) => [k, new Set([...d, ...(up.get(k)?.keys() ?? [])])] as const)]);
  for (const [k, m] of up) for (const id of m.keys()) bucket(known, k, () => new Set()).add(id);
  useSaveStatus.setState({ state: 'saving', pending: pendingCount() + [...up.values(), ...del.values()].reduce((s, x) => s + x.size, 0) });
  try {
    if (st !== null) {
      const { error } = await sb().from('settings').upsert({ id: 1, factory_name: st.factoryName, is_sample: st.isSample, updated_at: new Date().toISOString() });
      if (error) throw error;
    }
    for (const def of TABLES) {
      const m = up.get(def.key);
      if (m?.size) {
        await sendUpserts(def, [...m.values()]);
        up.delete(def.key);
      }
    }
    for (const def of [...TABLES].reverse()) {
      const s = del.get(def.key);
      if (s?.size) {
        await sendDeletes(def, [...s]);
        for (const id of s) known.get(def.key)?.delete(id);
        del.delete(def.key);
      }
    }
    failures = 0;
    running = false;
    inflight = new Map();
    if (pendingCount()) schedule(200);
    else useSaveStatus.setState({ state: 'saved', pending: 0, message: undefined });
    return !pendingCount();
  } catch (e) {
    // put back whatever was not sent (newer edits made meanwhile win)
    for (const [k, m] of up) for (const [id, r] of m) if (!upserts.get(k)?.has(id) && !deletes.get(k)?.has(id)) bucket(upserts, k, () => new Map()).set(id, r);
    for (const [k, s] of del) for (const id of s) if (!upserts.get(k)?.has(id)) bucket(deletes, k, () => new Set()).add(id);
    if (st !== null && settingsPending === null) settingsPending = st;
    failures++;
    running = false;
    inflight = new Map();
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Could not save';
    console.error('Save to Supabase failed:', e);
    useSaveStatus.setState({ state: 'error', pending: pendingCount(), message });
    if (failures === 1) notify('Could not save to the database. Will keep trying — check the internet connection.', 'error');
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, Math.min(30000, 2000 * 2 ** Math.min(failures - 1, 4)));
    return false;
  }
}

/* ---------- start / stop ---------- */
let applyingRemote = false;
let unsubscribe: (() => void) | null = null;

/** Put loaded data in the store without sending it back */
export function hydrate(db: DB) {
  known.clear();
  for (const def of TABLES) known.set(def.key, new Set(((db[def.key] ?? []) as { id: string }[]).map((r) => r.id)));
  applyingRemote = true;
  useStore.setState({ ...db });
  applyingRemote = false;
  useRefresh.setState({ last: Date.now() });
}

export function startSync() {
  stopSync();
  startLive();
  unsubscribe = useStore.subscribe((next, prev) => {
    if (applyingRemote) return;
    diff(next, prev);
    if (pendingCount()) schedule();
  });
}

export function stopSync() {
  stopLive();
  unsubscribe?.();
  unsubscribe = null;
  if (timer) clearTimeout(timer);
  timer = null;
  upserts.clear();
  deletes.clear();
  settingsPending = null;
  useSaveStatus.setState({ state: 'saved', pending: 0, message: undefined });
}

export const hasUnsaved = () => pendingCount() > 0 || running;

/* ---------- fresh data: pull to refresh, coming back to the app ---------- */
export const useRefresh = create<{ busy: boolean; last: number }>(() => ({ busy: false, last: Date.now() }));

const busyWith = (k: Collection, id: string) => !!(upserts.get(k)?.has(id) || deletes.get(k)?.has(id) || inflight.get(k)?.has(id));
const same = (def: TableDef, a: Record<string, unknown>, b: Record<string, unknown>) => JSON.stringify(toRow(def, a)) === JSON.stringify(toRow(def, b));

/** Load everything again and show it, keeping edits of this device that are not saved yet.
 *  Records that did not change keep their place, so nothing on screen jumps. */
export async function refreshFromCloud(): Promise<boolean> {
  if (!supabase || !unsubscribe || useRefresh.getState().busy) return false; // demo, signed out, or already loading
  useRefresh.setState({ busy: true });
  try {
    await flush(); // send this device's edits first
    const db = await loadAll();
    if (running) return false; // a save started meanwhile; the next refresh will catch up
    const cur = useStore.getState();
    const patch: Record<string, unknown> = {};
    for (const def of TABLES) {
      const old = (cur[def.key] ?? []) as unknown as Record<string, unknown>[];
      const byId = new Map(old.map((r) => [r.id as string, r]));
      let list = ((db[def.key] ?? []) as unknown as Record<string, unknown>[]).map((r) => {
        const o = byId.get(r.id as string);
        return o && same(def, o, r) ? o : r;
      });
      // not saved yet here: keep it as it is on this device
      const ups = upserts.get(def.key);
      const dels = deletes.get(def.key);
      if (ups?.size || dels?.size) {
        list = list.filter((r) => !dels?.has(r.id as string)).map((r) => (ups?.get(r.id as string) as Record<string, unknown>) ?? r);
        for (const [id, r] of ups ?? []) if (!list.some((x) => x.id === id)) list.push(r);
      }
      known.set(def.key, new Set(((db[def.key] ?? []) as { id: string }[]).map((r) => r.id)));
      if (list.length !== old.length || list.some((r, i) => r !== old[i])) patch[def.key] = list;
    }
    if (settingsPending === null && (db.settings.factoryName !== cur.settings.factoryName || db.settings.isSample !== cur.settings.isSample)) patch.settings = db.settings;
    if (Object.keys(patch).length) {
      applyingRemote = true;
      useStore.setState(patch as Partial<DB>);
      applyingRemote = false;
    }
    return true;
  } catch (e) {
    console.error('Refresh from Supabase failed:', e);
    return false;
  } finally {
    useRefresh.setState({ busy: false, last: Date.now() });
  }
}

/* ---------- live updates from other devices (Supabase Realtime) ---------- */
let channel: RealtimeChannel | null = null;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;

function onLive(p: RealtimePostgresChangesPayload<Record<string, unknown>>) {
  if (p.table === 'settings') {
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => void refreshFromCloud(), 800);
    return;
  }
  const def = TABLES.find((d) => d.table === p.table);
  if (!def) return;
  const row = (p.eventType === 'DELETE' ? p.old : p.new) as Record<string, unknown>;
  const id = row?.id as string | undefined;
  if (!id || busyWith(def.key, id)) return; // this device has its own newer version
  const list = (useStore.getState()[def.key] ?? []) as unknown as Record<string, unknown>[];
  const i = list.findIndex((r) => r.id === id);
  let next: Record<string, unknown>[];
  if (p.eventType === 'DELETE') {
    if (i < 0) return;
    next = list.filter((r) => r.id !== id);
    known.get(def.key)?.delete(id);
  } else {
    const rec = fromRow<Record<string, unknown>>(def, row);
    if (i >= 0 && same(def, list[i], rec)) return; // our own save coming back
    next = i >= 0 ? list.map((r, k) => (k === i ? rec : r)) : [...list, rec];
    bucket(known, def.key, () => new Set()).add(id);
  }
  applyingRemote = true;
  useStore.setState({ [def.key]: next } as Partial<DB>);
  applyingRemote = false;
}

function startLive() {
  if (!supabase || channel) return;
  channel = supabase
    .channel('factory-db')
    .on('postgres_changes', { event: '*', schema: 'public' }, onLive)
    .subscribe((status) => {
      // the link came back after a break (phone asleep, no signal): catch up on what was missed
      if (status === 'SUBSCRIBED' && Date.now() - useRefresh.getState().last > 20_000) void refreshFromCloud();
    });
}
function stopLive() {
  if (channel && supabase) void supabase.removeChannel(channel);
  channel = null;
}

// warn before closing the tab while something is still being saved
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsaved()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}
