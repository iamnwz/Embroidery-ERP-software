// All app data lives in this in-memory store while the app is open.
// It is loaded from Supabase after login, and every change is saved back automatically
// by ./cloud.ts — pages only call these actions and never talk to the database.

import { create } from 'zustand';
import type { DB } from '../types';
import { buildSeed } from '../data/seed';
import { notify } from '../components/ui/toast';
import { closedLock } from './selectors';

type Collection = Exclude<keyof DB, 'settings'>;
type Item<K extends Collection> = DB[K][number];

export interface Actions {
  /** Add or update a record */
  save<K extends Collection>(key: K, record: Item<K>): void;
  remove<K extends Collection>(key: K, id: string): void;
  updateSettings(patch: Partial<DB['settings']>): void;
  /** Removes an item together with its rate-list rows (only allowed when it has no stock movements) */
  deleteItem(id: string): void;

  /** Replace everything with the sample data */
  resetDemo(): void;
  /** Remove all records (keeps categories, machines and the item list) */
  clearSample(): void;
  importData(db: DB): void;
}

export type Store = DB & Actions;

export const emptyDB = (): DB => ({
  settings: { factoryName: 'My Embroidery Factory', isSample: false },
  categories: [],
  companies: [],
  machines: [],
  items: [],
  rates: [],
  moves: [],
  entries: [],
  customers: [],
  orders: [],
  production: [],
  receipts: [],
  employees: [],
  stitches: [],
  attendance: [],
  advances: [],
  payroll: [],
  expenses: [],
  closings: [],
  archives: [],
  partners: [],
  exchange: [],
});

const dataOnly = (s: Store): DB => {
  const db = emptyDB();
  for (const k of Object.keys(db) as (keyof DB)[]) (db as any)[k] = (s as any)[k];
  return db;
};

const upsert = <T extends { id: string }>(list: T[], rec: T) =>
  list.some((x) => x.id === rec.id) ? list.map((x) => (x.id === rec.id ? rec : x)) : [...list, rec];

export const useStore = create<Store>()((set) => ({
  ...emptyDB(),

  save: (key, record) => {
    // a closed month is locked: its entries were folded into the opening figures (the closed-month archive keeps the detail)
    if (key === 'moves' || key === 'entries' || key === 'exchange') {
      const s = useStore.getState();
      const rec = record as { id: string; date: string };
      const lock = closedLock(s, rec.date, (s[key] as { id: string; date: string }[]).find((x) => x.id === rec.id)?.date);
      if (lock) {
        notify(lock, 'error');
        return;
      }
    }
    set((s) => ({ [key]: upsert(s[key] as any[], record as any) }) as Partial<Store>);
  },
  remove: (key, id) => set((s) => ({ [key]: (s[key] as any[]).filter((x) => x.id !== id) }) as Partial<Store>),
  updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

  deleteItem: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id), rates: s.rates.filter((r) => r.itemId !== id) })),

  // These replace a lot at once; the sync layer works out what to add/delete in the database.
  resetDemo: () => set((s) => ({ ...buildSeed(s.settings.factoryName) })),
  clearSample: () =>
    set((s) => ({
      items: s.items.map(({ companyId: _company, ...item }) => item), // the item list stays
      moves: [],
      entries: [],
      rates: [],
      companies: [],
      customers: [],
      orders: [],
      production: [],
      receipts: [],
      employees: [],
      stitches: [],
      attendance: [],
      advances: [],
      payroll: [],
      expenses: [],
      closings: [],
      archives: [],
      partners: [],
      exchange: [],
      settings: { ...s.settings, isSample: false },
    })),
  importData: (db) => set(() => ({ ...emptyDB(), ...db, settings: { ...emptyDB().settings, ...db.settings } })),
}));

export const getDB = (): DB => dataOnly(useStore.getState());
