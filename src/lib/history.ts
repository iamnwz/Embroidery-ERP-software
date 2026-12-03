// The complete history, rebuilt from the working data plus the closed-month archives.
//
// "Start new month" clears Stock IN / OUT / returns and company payments from the working data and
// folds them into opening figures. Each closed month keeps every cleared row in its archive, so here
// they are put back and the opening figures are set back to what they were before each close
// (newest close first). The result looks as if no month was ever closed: every month can be shown or
// exported in full detail again. Used for the yearly Excel file — never saved.

import type { DB } from '../types';

export function fullHistory(db: DB): DB {
  const archives = [...(db.archives ?? [])].sort((a, b) => b.id.localeCompare(a.id)); // newest first
  if (!archives.length) return db;

  const items = new Map(db.items.map((i) => [i.id, i]));
  const companies = new Map(db.companies.map((c) => [c.id, c]));
  // anything deleted since it was archived comes back from the snapshot (newest snapshot wins)
  for (const a of archives) {
    for (const i of a.data.snap?.items ?? []) if (!items.has(i.id)) items.set(i.id, { ...i, active: false });
    for (const c of a.data.snap?.companies ?? []) if (!companies.has(c.id)) companies.set(c.id, c);
  }
  // opening figures as they were before each close
  for (const a of archives) {
    for (const x of a.data.items ?? []) {
      const i = items.get(x.id);
      if (i) items.set(x.id, { ...i, openingQty: x.old });
    }
    for (const x of a.data.companies ?? []) {
      const c = companies.get(x.id);
      if (c) companies.set(x.id, { ...c, openingBalance: x.old, openingDate: x.oldDate });
    }
  }

  const seenMoves = new Set(db.moves.map((m) => m.id));
  const seenEntries = new Set(db.entries.map((e) => e.id));
  const oldMoves = archives.flatMap((a) => a.data.moves ?? []).filter((m) => !seenMoves.has(m.id) && (seenMoves.add(m.id), true));
  const oldEntries = archives.flatMap((a) => a.data.entries ?? []).filter((e) => !seenEntries.has(e.id) && (seenEntries.add(e.id), true));
  const archived = new Set(archives.map((a) => a.id));

  return {
    ...db,
    items: [...items.values()],
    companies: [...companies.values()],
    moves: [...oldMoves, ...db.moves].sort((a, b) => a.date.localeCompare(b.date)),
    entries: [...oldEntries, ...db.entries].sort((a, b) => a.date.localeCompare(b.date)),
    // a closed month with its archive is now complete again; its summary would count it twice
    closings: db.closings.filter((c) => !archived.has(c.id)),
  };
}

/** Closed months whose detail was cleared before archives existed (only their summary is known) */
export function summaryOnlyMonths(db: DB) {
  const archived = new Set((db.archives ?? []).map((a) => a.id));
  return new Set(db.closings.filter((c) => !archived.has(c.id)).map((c) => c.id));
}
