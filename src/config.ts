// Lists used across the app. Categories and machines are managed inside the app (Settings / Machines).

import type { FieldKey } from './types';

export const CURRENCY = 'Rs';

/** Labels for the flexible item fields */
export const FIELD_LABELS: Record<FieldKey, string> = {
  group: 'Group',
  name: 'Item',
  size: 'Size',
  type: 'Type',
  code: 'Code',
  description: 'Description',
  gaz: 'GAZ',
};
export const ALL_FIELDS: FieldKey[] = ['group', 'name', 'size', 'type', 'code', 'description', 'gaz'];

export const PAYMENT_METHODS = ['Cash', 'Online', 'Cheque', 'Bank'];

export const UNITS = ['Pcs', 'Kg', 'Gram', 'Cone', 'Roll', 'Packet', 'Meter', 'Gaz', 'Box', 'Dozen'];

/** Suggestions for the expense category (any other text can be typed) */
export const EXPENSE_CATEGORIES = ['Diesel / Generator', 'Electricity', 'Machine Repair', 'Transport', 'Rent', 'Tea / Food', 'Other'];

/** Suggestions for the garment type of an order (any other text can be typed) */
export const GARMENTS = ['Shirt', 'Kameez front', 'Kurti', 'Dupatta', 'Lehenga panel', 'Sleeves', 'Neckline', 'Daman', 'Shalwar', 'Front + back'];
