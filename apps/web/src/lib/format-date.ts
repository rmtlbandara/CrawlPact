/**
 * Timestamp formatting for every product surface (Phase 1 UI overhaul, 2026-10-01). Evidence and
 * operational records are compared across people and machines, so they are always shown in UTC
 * with an explicit "UTC" label — never in the reader's locale or timezone, which previously made
 * the same scan read "8/1/2026, 2:30:00 PM" for one person and "01/08/2026, 09:00:00" for another,
 * and differed between server render and hydration. Calendar-only dates (YYYY-MM-DD) are parsed as
 * UTC midnight, so formatting them in UTC also avoids an off-by-one-day shift.
 */
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "1 Oct 2026, 10:31 UTC" — or "—" when there is no valid value. */
export function formatDateTimeUtc(value: DateInput): string {
  const date = toDate(value);
  return date ? `${DATE_TIME.format(date)} UTC` : "—";
}

/** "1 Oct 2026" — or "—" when there is no valid value. */
export function formatDateUtc(value: DateInput): string {
  const date = toDate(value);
  return date ? DATE.format(date) : "—";
}
