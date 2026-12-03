import { useRef, useState } from 'react';
import { Download, Upload, RotateCcw, Plus, CalendarCheck2, ShieldAlert } from 'lucide-react';
import { FactoryResetModal, StartNewMonthModal } from '../components/MonthClose';
import { lastClosedMonth } from '../store/selectors';
import { demoMode } from '../lib/supabase';
import { Box, Field, Modal, FormButtons, PageHeader, confirmAction } from '../components/ui';
import { YearExportButton } from '../components/YearExport';
import { notify } from '../components/ui/toast';
import { getDB, useStore } from '../store/store';
import { ALL_FIELDS, FIELD_LABELS } from '../config';
import { downloadBlob } from '../lib/files';
import { fmtMonth, today, uid } from '../lib/format';
import type { Category, DB, FieldKey } from '../types';

export default function SettingsPage() {
  const db = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(db.settings.factoryName);
  const [cat, setCat] = useState<Category | 'new' | null>(null);
  const [panel, setPanel] = useState<'month' | 'reset' | null>(null);

  const exportBackup = () => {
    downloadBlob(`stock-backup-${today()}.json`, new Blob([JSON.stringify(getDB(), null, 2)], { type: 'application/json' }));
    notify('Backup file downloaded');
  };
  const importBackup = async (file?: File) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as DB;
      if (!data || !Array.isArray(data.items) || !Array.isArray(data.moves)) throw new Error('bad');
      if (!(await confirmAction('This will replace all stock records with the backup file. Continue?', 'Restore'))) return;
      db.importData(data);
      setName(data.settings?.factoryName ?? name);
      notify('Backup restored');
    } catch {
      notify('This file is not a valid backup of this version', 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const itemsIn = (c: Category) => db.items.filter((i) => i.categoryId === c.id).length;

  return (
    <>
      <PageHeader title="Settings & backup" />
      <div className="stack" style={{ maxWidth: 760 }}>
        <Box title="Factory name">
          <div style={{ padding: 16 }} className="row">
            <Field label="Shown in the menu and on reports">
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} style={{ width: 340 }} />
            </Field>
            <button className="btn btn-primary" style={{ alignSelf: 'flex-end' }} onClick={() => { db.updateSettings({ factoryName: name }); notify('Saved'); }}>Save</button>
          </div>
        </Box>

        <Box title="Material categories" actions={<button className="btn btn-sm" onClick={() => setCat('new')}><Plus size={14} /> Add category</button>}>
          <div style={{ padding: '6px 16px 14px' }}>
            <p className="muted small" style={{ margin: '6px 0 10px' }}>Each category decides which details its items have (for example SEQ: Size, Type, Code). Add new categories here at any time.</p>
            <div className="cat-list">
              {[...db.categories].sort((a, b) => a.sort - b.sort).map((c) => (
                <button key={c.id} className="cat-row" onClick={() => setCat(c)}>
                  <b>{c.name}</b>
                  <span className="muted">{c.fields.map((f) => FIELD_LABELS[f]).join(' · ')}{c.groups.length ? ` — groups: ${c.groups.join(', ')}` : ''}</span>
                  <span className="muted small">{itemsIn(c)} items</span>
                </button>
              ))}
            </div>
          </div>
        </Box>

        <Box title="Yearly Excel record">
          <div style={{ padding: 16 }} className="stack">
            <p className="muted" style={{ margin: 0 }}>One Excel file per year with a tab for every month (Nov 26, Dec 26 …). Each month’s profit, stock, companies, customers & orders, staff pay and expenses are on one sheet, top to bottom. Closed months are included in full.</p>
            <div className="row"><YearExportButton primary label="Download yearly Excel" /></div>
          </div>
        </Box>

        <Box title="Backup">
          <div style={{ padding: 16 }} className="stack">
            <p className="muted" style={{ margin: 0 }}>All records are saved online in your database. A backup file is an extra copy you can keep on your own computer.</p>
            <div className="row">
              <button className="btn" onClick={exportBackup}><Download size={16} /> Download backup</button>
              <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restore from backup</button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => importBackup(e.target.files?.[0])} />
            </div>
          </div>
        </Box>

        <Box title="Month-end and reset">
          <div className="mr">
            <div className="mr-row">
              <div>
                <h3>Start new month</h3>
                <p>Closes the finished month: remaining stock becomes the new opening stock, company balances carry forward, and that month’s Stock IN / OUT and company payments are moved into the closed-month record (still in the yearly Excel). Items, companies, customers, employees, orders and everything else stay.</p>
                {lastClosedMonth(db) && <p className="mr-meta">Last closed: <b>{fmtMonth(lastClosedMonth(db))}</b></p>}
              </div>
              <button className="btn btn-primary" onClick={() => setPanel('month')}><CalendarCheck2 size={16} /> Start new month</button>
            </div>
            <div className="mr-row danger">
              <div>
                <h3>Factory reset</h3>
                <p>Wipes every business record and puts the original 112-item catalogue back at zero stock. Only for starting the software from scratch.</p>
              </div>
              <button className="btn btn-danger-outline" onClick={() => setPanel('reset')}><ShieldAlert size={16} /> Factory reset…</button>
            </div>
            {demoMode && (
              <div className="mr-row">
                <div>
                  <h3>Sample data (demo only)</h3>
                  <p>Fill the demo with made-up orders, staff and expenses for trying the software.</p>
                </div>
                <button
                  className="btn"
                  onClick={async () => {
                    if (await confirmAction('Replace ALL records with the sample data?', 'Load sample data')) {
                      db.resetDemo();
                      notify('Sample data loaded');
                    }
                  }}
                >
                  <RotateCcw size={16} /> Load sample data
                </button>
              </div>
            )}
          </div>
        </Box>
      </div>
      {cat && <CategoryForm category={cat === 'new' ? undefined : cat} onClose={() => setCat(null)} />}
      {panel === 'month' && <StartNewMonthModal onClose={() => setPanel(null)} />}
      {panel === 'reset' && <FactoryResetModal onClose={() => setPanel(null)} />}
    </>
  );
}

function CategoryForm({ category, onClose }: { category?: Category; onClose: () => void }) {
  const db = useStore();
  const [f, setF] = useState({ name: category?.name ?? '', fields: category?.fields ?? (['name', 'description'] as FieldKey[]), groups: (category?.groups ?? []).join(', '), unit: category?.unit ?? '' });
  const toggle = (k: FieldKey) => setF((x) => ({ ...x, fields: x.fields.includes(k) ? x.fields.filter((y) => y !== k) : ALL_FIELDS.filter((y) => y === k || x.fields.includes(y)) }));
  const save = () => {
    if (!f.name.trim()) return notify('Please enter the category name', 'error');
    if (!f.fields.some((k) => k !== 'gaz' && k !== 'group')) return notify('Tick at least one of Item, Size, Type, Code or Description', 'error');
    if (db.categories.some((c) => c.id !== category?.id && c.name.trim().toLowerCase() === f.name.trim().toLowerCase())) return notify('This category already exists', 'error');
    const groups = f.groups.split(',').map((g) => g.trim()).filter(Boolean);
    db.save('categories', {
      id: category?.id ?? uid(),
      name: f.name.trim().toUpperCase(),
      fields: groups.length && !f.fields.includes('group') ? (['group', ...f.fields] as FieldKey[]) : f.fields,
      groups,
      unit: f.unit.trim() || undefined,
      sort: category?.sort ?? Math.max(0, ...db.categories.map((c) => c.sort)) + 1,
    });
    notify('Category saved');
    onClose();
  };
  const del = async () => {
    if (!category) return;
    if (db.items.some((i) => i.categoryId === category.id)) return notify('This category has items, so it cannot be deleted.', 'error');
    if (await confirmAction(`Delete category ${category.name}?`)) {
      db.remove('categories', category.id);
      onClose();
    }
  };
  return (
    <Modal title={category ? `Category ${category.name}` : 'Add category'} onClose={onClose} width={560} footer={<FormButtons onSave={save} onCancel={onClose} onDelete={category ? del : undefined} />}>
      <div className="form">
        <Field label="Name">
          <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. POLYESTER" />
        </Field>
        <Field label="Default unit">
          <input className="input" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="e.g. Cone, Pcs, Kg" />
        </Field>
        <Field label="Details its items have" wide>
          <div className="machine-pick">
            {ALL_FIELDS.map((k) => (
              <button type="button" key={k} className={`mbtn ${f.fields.includes(k) ? 'on' : ''}`} onClick={() => toggle(k)}>{FIELD_LABELS[k]}</button>
            ))}
          </div>
        </Field>
        <Field label="Groups (optional, comma separated)" wide hint="Sections inside this category, e.g. Head Parts, Electronic, Device Parts, Bearing">
          <input className="input" value={f.groups} onChange={(e) => setF({ ...f, groups: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
