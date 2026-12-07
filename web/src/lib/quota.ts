// Wording for quota rules (FR-QUO-02).
import type { QuotaMetric } from './types';

export const quotaMetrics: Record<QuotaMetric, string> = {
  hours_per_day: 'Hours per day',
  hours_per_week: 'Hours per week',
  bookings_per_week: 'Bookings per week',
  max_active: 'Active bookings at once',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** '1.5 hours', '2 bookings' */
export function quotaAmount(metric: QuotaMetric, n: number): string {
  return plural(Number(n), metric.startsWith('hours') ? 'hour' : 'booking');
}

/** '4 hours per week', '1 booking at once' */
export function quotaText(metric: QuotaMetric, max: number): string {
  const period = { hours_per_day: 'per day', hours_per_week: 'per week', bookings_per_week: 'per week', max_active: 'at once' }[metric];
  return `${quotaAmount(metric, max)} ${period}`;
}
