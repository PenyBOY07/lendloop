/** Date-only helpers. All loan dates are "YYYY-MM-DD" strings in UTC. */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export function todayUtc(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

const HOUR_MS = 3_600_000;

/**
 * The range of dates that are "today" somewhere on Earth right now, from
 * UTC-12 (earliest) to UTC+14 (latest). The server doesn't know the user's
 * timezone, so rules about "today" accept any date in this range. Without it,
 * someone in New York picking today's date at 9pm (already tomorrow in UTC)
 * was told the date was in the past.
 */
export function todayAnywhere(now: number = Date.now()) {
  return {
    earliest: todayUtc(now - 12 * HOUR_MS),
    latest: todayUtc(now + 14 * HOUR_MS),
  };
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  const ms =
    new Date(`${to}T00:00:00Z`).getTime() -
    new Date(`${from}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

/** Inclusive ranges overlap when each starts on/before the other ends. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}
