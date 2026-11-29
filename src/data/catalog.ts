// The factory's real stock catalog (from the sheet "STOCK - Sheet3"), spellings cleaned up.
// Items only: no quantities, rates or transactions. Stock is entered by the owner.

import type { Category, Item } from '../types';

export const CATALOG_CATEGORIES: Category[] = [
  { id: 'seq', name: 'SEQ', fields: ['size', 'code', 'type', 'gaz'], groups: [], sort: 1 },
  { id: 'zari', name: 'ZARI', fields: ['name', 'description'], groups: [], unit: 'Cone', sort: 2 },
  { id: 'thread', name: 'THREAD', fields: ['type', 'description', 'code'], groups: [], unit: 'Cone', sort: 3 },
  { id: 'dori', name: 'DORI', fields: ['name', 'description'], groups: [], unit: 'Cone', sort: 4 },
  { id: 'parts', name: 'PARTS', fields: ['group', 'name', 'description'], groups: ['Head Parts', 'Electronic', 'Device Parts', 'Bearing'], unit: 'Pcs', sort: 5 },
];

const SEQ_SIZES = ['3MM', '5MM', '7MM', '9MM'];
// [code, type]
const SEQ_CODES: [string | undefined, string][] = [
  ['357', 'PL'],
  ['357', 'CUP'],
  ['322', 'PL'],
  ['322', 'CUP'],
  ['304', 'PL'],
  ['304', 'CUP'],
  ['901', 'PL'],
  ['901', 'CUP'],
  [undefined, 'Glitter'],
  [undefined, 'Multi Pani'],
  [undefined, 'Sil Glitter'],
  [undefined, 'Color'],
];
const ZARI = ['7602', '7625', '1128', '1502', '1507', 'Zebra'];
const THREAD = ['Nylon', 'Bobbin', 'Fusing', 'Polyester', 'Viscose'];
const DORI = ['Batla', 'Matching', 'White-Gold', 'Jhilmil'];
const PARTS: Record<string, string[]> = {
  'Head Parts': [
    'Driving Lever M2',
    'Driving Lever M1',
    'Pin Driving Lever',
    'Pin Connector',
    'Half Gear',
    'Full Gear',
    'Sound Lever M1',
    'Sound Lever M2',
    'Sound Cam M2',
    'Main Cam',
    'Bom Cam',
    'Jump Solenoid',
    'Jump Motor',
    'Sound Gutka',
    'Wiper',
    'Head Jali',
    'Velcro (Walkrow)',
    'Nozzle',
    'Gutka Rubber F9',
    'Driving Lever Bearing',
    'Bearing Pantograph',
    'Pantograph Clip',
  ],
  Electronic: [
    'Signal Card',
    'Head P.C Card (Shaheen)',
    'Head P.C Card (Greet)',
    'Head P.C Card (M5)',
    'Sequence Card',
    'Sequence Card (V1)',
    'Dori Jesilic Card',
    'Dori Dahao Card',
    'Dori Dahao Card (4.0)',
    'Dori Lever Card',
    'Cutter Card',
    'Dori Device R1',
    'Dori Device L9',
    'Cutter Sensor Card M2',
    'Cutter Sensor',
  ],
  'Device Parts': ['Twin Cutter L', 'Twin Cutter R', 'Twin Cutter Bara L', 'Twin Cutter Bara R', 'Fork L', 'Fork R'],
  Bearing: ['635', '627', '628', '6005 Great Bom', 'U-Shaheen', 'U-Great'],
};

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Every catalog item with zero stock. Ids are fixed, so the app and the database agree. */
export function catalogItems(): Item[] {
  const item = (id: string, categoryId: string, fields: Partial<Item>): Item => {
    const unit = CATALOG_CATEGORIES.find((c) => c.id === categoryId)!.unit;
    return { id, categoryId, ...fields, ...(unit ? { unit } : {}), openingQty: 0, active: true };
  };
  return [
    ...SEQ_CODES.flatMap(([code, type]) =>
      SEQ_SIZES.map((size) => item(`seq-${slug(`${code ?? ''} ${type}`)}-${slug(size)}`, 'seq', { size, ...(code ? { code } : {}), type })),
    ),
    ...ZARI.map((name) => item(`zari-${slug(name)}`, 'zari', { name })),
    ...THREAD.map((type) => item(`thread-${slug(type)}`, 'thread', { type })),
    ...DORI.map((name) => item(`dori-${slug(name)}`, 'dori', { name })),
    ...Object.entries(PARTS).flatMap(([group, names]) => names.map((name) => item(`parts-${slug(group)}-${slug(name)}`, 'parts', { group, name }))),
  ];
}
