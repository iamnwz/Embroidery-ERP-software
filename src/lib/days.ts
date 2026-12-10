import { today } from './format';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Short weekday name of an ISO date: Mon, Tue … */
export const dayName = (iso: string) => WEEKDAY[new Date(`${iso}T00:00:00`).getDay()];

/** All dates of a month, 1 to 30/31 */
export function allDays(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** Days of the month up to today, newest first */
export const monthDays = (month: string) => allDays(month).filter((d) => d <= today()).reverse();
