import type { DB } from '../types';
import { downloadBlob } from './files';
import type { ExportChoice } from './yearMonths';

/** Builds the yearly workbook (one tab per month) and saves it. The Excel library is loaded only when needed. */
export async function downloadYearExcel(db: DB, choice: ExportChoice) {
  const { buildYearWorkbook, yearFileName } = await import('./yearExport');
  const wb = await buildYearWorkbook(db, choice);
  const buf = await wb.xlsx.writeBuffer();
  const name = yearFileName(db, choice);
  downloadBlob(name, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  return name;
}
