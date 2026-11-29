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
export const supabase = { from: table } as any;
export const supabaseConfigured = true;
export const demoMode = false;
