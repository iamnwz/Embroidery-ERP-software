// Stand-in for src/lib/supabase.ts in tests: records every write instead of sending it.
export const ops: { op: 'upsert' | 'delete'; table: string; rows?: Record<string, unknown>[]; ids?: string[] }[] = [];
const table = (name: string) => ({
  upsert: async (rows: Record<string, unknown> | Record<string, unknown>[]) => {
    ops.push({ op: 'upsert', table: name, rows: Array.isArray(rows) ? rows : [rows] });
    return { error: null };
  },
  delete: () => ({
    in: async (_col: string, ids: string[]) => {
      ops.push({ op: 'delete', table: name, ids });
      return { error: null };
    },
  }),
});
/** live updates: tests push database changes through `live` as if another device made them */
export let live: ((p: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; table: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void) | null = null;
const channel = () => {
  const ch = {
    on: (_t: string, _f: unknown, cb: typeof live) => ((live = cb), ch),
    subscribe: () => ch,
  };
  return ch;
};
export const supabase = { from: table, channel, removeChannel: async () => ((live = null), 'ok') } as any;
export const supabaseConfigured = true;
export const demoMode = false;
