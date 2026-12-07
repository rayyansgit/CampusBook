// Arithmetic for the admin dashboard. The database sends totals; averages are worked out here.
import type { UsageRow } from './types';

export const sum = <T,>(rows: T[], f: (r: T) => number): number => rows.reduce((t, r) => t + Number(f(r)), 0);
/** a / b, or null when there is nothing to divide by. */
export const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
export const pct = (x: number | null): string => (x === null ? '-' : `${Math.round(x * 100)}%`);
export const num = (x: number | null, unit = ''): string => (x === null ? '-' : `${x.toFixed(1)}${unit}`);
export const utilization = (r: UsageRow): number | null => ratio(Number(r.booked_hours), Number(r.bookable_hours));
