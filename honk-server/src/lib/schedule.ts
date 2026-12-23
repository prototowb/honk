// Normalize a scheduled_at timestamp to canonical UTC ISO 8601.
//
// Strict on purpose (INIT-021). `new Date()` accepts almost anything: "Friday 9"
// becomes the year 2001, i.e. overdue, so the scheduler would publish it within
// a minute. "06-07-2026" and "2027-02-30" silently become other days. Only a full
// ISO date AND time is accepted, and it must be a real calendar date.
//
// A time without an offset is read as this machine's local time (right for a
// local single-user server) and flagged so callers can warn.

const ISO = /^(\d{4})-(\d{2})-(\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/;
const HAS_TZ = /(?:Z|[+-]\d{2}:?\d{2})$/;

export function hasExplicitTimezone(input: string): boolean {
  return typeof input === 'string' && ISO.test(input.trim()) && HAS_TZ.test(input.trim());
}

export function normalizeScheduledAt(input: string | null | undefined): string | null {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'string') throw new Error('scheduled_at must be an ISO 8601 string.');

  const s = input.trim();
  const m = ISO.exec(s);
  const [y, mo, d] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  const daysInMonth = m && mo >= 1 && mo <= 12 ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : 0;
  const date = m && d >= 1 && d <= daysInMonth ? new Date(s.replace(' ', 'T')) : null;
  if (!date || Number.isNaN(date.getTime()))
    throw new Error(`scheduled_at "${s}" is not a valid ISO 8601 date and time. `
      + `Use e.g. "2027-06-15T13:00:00Z" or "2027-06-15T09:00:00-04:00". Relative or partial dates are not accepted.`);
  return date.toISOString();
}

// Refuse a time that has already passed. A minute or two of slack covers "now".
export function assertFuture(iso: string | null, now = new Date()): void {
  if (iso && new Date(iso).getTime() < now.getTime() - 2 * 60_000)
    throw new Error(`scheduled_at ${iso} is in the past. Pick a future time, or omit it and use queue_dispatch to publish now.`);
}

// Standard warning for a timezone-less timestamp, or '' when one was given.
export function timezoneWarning(input: string | null | undefined): string {
  return (input && hasExplicitTimezone(input))
    ? ''
    : 'No timezone given: read as this machine\'s local time. Add an explicit offset (Z or ±HH:MM) to be unambiguous.';
}

export function isPast(isoString: string, now = new Date()): boolean {
  return new Date(isoString) <= now;
}
