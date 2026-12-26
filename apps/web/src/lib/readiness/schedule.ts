/** Local-time scheduling with daylight saving handled by the platform's time-zone data. */

function offsetMs(zone: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
  );
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** UTC instant of a local wall-clock hour. A time skipped by daylight saving moves forward. */
function toUtc(zone: string, y: number, m: number, d: number, hour: number): Date {
  const wall = Date.UTC(y, m, d, hour);
  const first = wall - offsetMs(zone, new Date(wall));
  const second = wall - offsetMs(zone, new Date(first));
  // Inside a skipped hour neither instant shows the asked time. The later one is after the gap.
  const exists = second + offsetMs(zone, new Date(second)) === wall;
  return new Date(exists ? second : Math.max(first, second));
}

export type Cadence = {
  frequency: "weekly" | "monthly";
  /** Weekly: 0 Sunday to 6 Saturday. Monthly: day 1 to 28. */
  day: number;
  hour: number;
  timeZone: string;
};

export function nextRun(c: Cadence, after: Date): Date {
  const local = new Date(after.getTime() + offsetMs(c.timeZone, after));
  for (let i = 0; i < 40; i += 1) {
    const day = new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i),
    );
    const match = c.frequency === "weekly" ? day.getUTCDay() === c.day : day.getUTCDate() === c.day;
    if (!match) continue;
    const at = toUtc(c.timeZone, day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), c.hour);
    if (at > after) return at;
  }
  throw new Error("No matching day for this schedule");
}

/** The local calendar date of a run. One report exists per schedule and date. */
export function periodKey(c: Cadence, run: Date): string {
  return new Date(run.getTime() + offsetMs(c.timeZone, run)).toISOString().slice(0, 10);
}
