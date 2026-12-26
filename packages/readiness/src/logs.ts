/**
 * Local crawler-log analysis. Pure and synchronous, so it can run entirely in the visitor's
 * browser: nothing here fetches, stores or reports anything. The result holds counts only — no
 * IP addresses, query strings, cookies or raw lines.
 */

export type LogBot = { token: string; name: string; operator: string; purpose: string };
export type IpRanges = { snapshotDate: string; byToken: Record<string, string[]> };
export type Identity = "verified" | "claimed" | "inconclusive";

export type LogFormat = "combined" | "cloudflare_json" | "csv";

export type LogEntry = {
  time: Date;
  ip: string | null;
  path: string;
  status: number;
  userAgent: string;
};

const MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/** `10/Oct/2026:13:55:36 +0530`, converted to UTC. */
export function parseClfTime(text: string): Date | null {
  const m = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(text);
  if (!m || MONTHS[m[2]!] === undefined) return null;
  const utc = Date.UTC(+m[3]!, MONTHS[m[2]!]!, +m[1]!, +m[4]!, +m[5]!, +m[6]!);
  const offset = (+m[8]! * 60 + +m[9]!) * 60_000 * (m[7] === "-" ? -1 : 1);
  return new Date(utc - offset);
}

const COMBINED =
  /^(\S+) \S+ \S+ \[([^\]]+)\] "(?:[A-Z]+) (\S+)(?: [^"]*)?" (\d{3}) \S+(?: "(?:[^"\\]|\\.)*" "((?:[^"\\]|\\.)*)")?/;

/** Removes the query, then anything in the path that looks like a token, email or long id. */
export function redactPath(raw: string): string {
  let path = raw;
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return "/[redacted]";
    }
  }
  path = path.split(/[?#;]/)[0] || "/";
  const parts = path.split("/").map((segment) => {
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return "[redacted]";
    }
    if (/@/.test(decoded)) return "[redacted]";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(decoded)) return "[redacted]";
    if (/^\+?\d{6,}$/.test(decoded)) return "[redacted]";
    if (/^[A-Za-z0-9_=.-]{24,}$/.test(decoded) && /\d/.test(decoded) && !/-.*-.*-/.test(decoded))
      return "[redacted]";
    return segment.slice(0, 80);
  });
  return parts.slice(0, 8).join("/") || "/";
}

function toDate(value: unknown): Date | null {
  if (typeof value === "number" || (typeof value === "string" && /^\d{10,19}$/.test(value))) {
    const digits = String(value);
    // Seconds, milliseconds, microseconds or nanoseconds.
    const date = new Date(Number(digits.slice(0, 13).padEnd(13, "0")));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return null;
  // Without an offset the time is taken as UTC, and the page says so.
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(zoned);
  return Number.isNaN(date.getTime()) ? null : date;
}

const FIELD_NAMES = {
  time: ["EdgeStartTimestamp", "datetime", "timestamp", "time", "date"],
  ip: ["ClientIP", "clientIP", "client_ip", "ip"],
  path: ["ClientRequestPath", "ClientRequestURI", "clientRequestPath", "path", "url"],
  status: ["EdgeResponseStatus", "edgeResponseStatus", "status"],
  userAgent: ["ClientRequestUserAgent", "userAgent", "user_agent", "ua"],
} as const;

function fromRecord(get: (name: string) => unknown): LogEntry | null {
  const pick = (field: keyof typeof FIELD_NAMES) => {
    for (const name of FIELD_NAMES[field]) {
      const value = get(name);
      if (value !== undefined && value !== null && value !== "") return value;
    }
    return undefined;
  };
  const time = toDate(pick("time"));
  const status = Number(pick("status"));
  const path = pick("path");
  const userAgent = pick("userAgent");
  if (!time || !Number.isInteger(status) || status < 100 || status > 599) return null;
  if (typeof path !== "string" || typeof userAgent !== "string") return null;
  const ip = pick("ip");
  return { time, ip: typeof ip === "string" ? ip : null, path, status, userAgent };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells;
}

function ipBytes(ip: string): number[] | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const bytes = ip.split(".").map(Number);
    return bytes.every((b) => b <= 255) ? bytes : null;
  }
  if (!ip.includes(":") || !/^[0-9a-f:]+$/i.test(ip)) return null;
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const groups = (part: string | undefined) => (part ? part.split(":") : []);
  const head = groups(halves[0]);
  const tail = groups(halves[1]);
  const gap = 8 - head.length - tail.length;
  if (halves.length === 1 ? gap !== 0 : gap < 1) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? gap : 0).fill("0"), ...tail];
  if (all.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return all.flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]);
}

export function ipInRange(ip: string, cidr: string): boolean {
  const [base, bitsText] = cidr.split("/");
  const a = ipBytes(ip);
  const b = ipBytes(base ?? "");
  if (!a || !b || a.length !== b.length) return false;
  let bits = bitsText === undefined ? a.length * 8 : Number(bitsText);
  if (!Number.isInteger(bits) || bits < 0 || bits > a.length * 8) return false;
  for (let i = 0; bits > 0; i += 1, bits -= 8) {
    const mask = bits >= 8 ? 255 : (255 << (8 - bits)) & 255;
    if ((a[i]! & mask) !== (b[i]! & mask)) return false;
  }
  return true;
}

export type LogGroup = {
  bot: string;
  operator: string;
  purpose: string;
  identity: Identity;
  requests: number;
  statuses: Record<"2xx" | "3xx" | "4xx" | "5xx" | "other", number>;
};

export type LogSummary = {
  format: LogFormat | null;
  lines: number;
  malformed: number;
  malformedLines: number[];
  duplicates: number;
  otherRequests: number;
  /** Declared automated clients that are not in the crawler list. */
  unknownBots: number;
  from: string | null;
  to: string | null;
  groups: LogGroup[];
  paths: { bot: string; path: string; requests: number }[];
  pathsTruncated: boolean;
  days: { day: string; bot: string; requests: number }[];
  rangesDate: string | null;
};

const MAX_PATHS = 5_000;
const MAX_DEDUPE = 200_000;
const STALE_DAYS = 90;

export class LogAnalyzer {
  private format: LogFormat | null = null;
  private header: string[] | null = null;
  private lines = 0;
  private malformed = 0;
  private malformedLines: number[] = [];
  private duplicates = 0;
  private other = 0;
  private unknownBots = 0;
  private from: number | null = null;
  private to: number | null = null;
  private groups = new Map<string, LogGroup>();
  private paths = new Map<string, number>();
  private pathsTruncated = false;
  private days = new Map<string, number>();
  private seen = new Set<string>();
  private tokens: { bot: LogBot; pattern: RegExp }[];

  constructor(
    bots: readonly LogBot[],
    private ranges: IpRanges | null,
  ) {
    this.tokens = bots
      .map((bot) => ({
        bot,
        pattern: new RegExp(
          `(^|[^a-z0-9-])${bot.token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9-]|$)`,
          "i",
        ),
      }))
      .sort((a, b) => b.bot.token.length - a.bot.token.length);
  }

  push(line: string): void {
    const text = line.replace(/\r$/, "");
    if (!text.trim()) return;
    if (this.format === null) {
      if (text.trimStart().startsWith("{")) this.format = "cloudflare_json";
      else if (COMBINED.test(text)) this.format = "combined";
      else if (text.includes(",") && /user.?agent|(^|,)"?ua"?(,|$)/i.test(text)) {
        this.format = "csv";
        this.header = splitCsvLine(text.replace(/^\ufeff/, "")).map((h) => h.trim());
        return;
      }
    }
    this.lines += 1;
    const entry = this.parse(text);
    if (!entry) {
      this.malformed += 1;
      if (this.malformedLines.length < 20) this.malformedLines.push(this.lines);
      return;
    }
    this.add(entry, text);
  }

  private parse(text: string): LogEntry | null {
    if (this.format === "cloudflare_json") {
      try {
        const record = JSON.parse(text) as Record<string, unknown>;
        return fromRecord((name) => record[name]);
      } catch {
        return null;
      }
    }
    if (this.format === "csv") {
      const cells = splitCsvLine(text);
      return fromRecord((name) => {
        const index = this.header!.findIndex((h) => h.toLowerCase() === name.toLowerCase());
        return index < 0 ? undefined : cells[index];
      });
    }
    const m = COMBINED.exec(text);
    if (!m || m[5] === undefined) return null;
    const time = parseClfTime(m[2]!);
    return time ? { time, ip: m[1]!, path: m[3]!, status: Number(m[4]), userAgent: m[5] } : null;
  }

  private add(entry: LogEntry, raw: string): void {
    const match = this.tokens.find(({ pattern }) => pattern.test(entry.userAgent));
    if (!match) {
      if (/bot|crawl|spider/i.test(entry.userAgent)) this.unknownBots += 1;
      else this.other += 1;
      return;
    }
    // Identical raw lines: an overlapping export, not a second request. Held in memory only.
    if (this.seen.has(raw)) {
      this.duplicates += 1;
      return;
    }
    if (this.seen.size < MAX_DEDUPE) this.seen.add(raw);

    const at = entry.time.getTime();
    this.from = this.from === null ? at : Math.min(this.from, at);
    this.to = this.to === null ? at : Math.max(this.to, at);
    const { bot } = match;
    const identity = this.identify(bot, entry);
    const key = `${bot.token}|${identity}`;
    let group = this.groups.get(key);
    if (!group) {
      group = {
        bot: bot.name,
        operator: bot.operator,
        purpose: bot.purpose,
        identity,
        requests: 0,
        statuses: { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0, other: 0 },
      };
      this.groups.set(key, group);
    }
    group.requests += 1;
    const klass = `${Math.floor(entry.status / 100)}xx`;
    group.statuses[klass in group.statuses ? (klass as "2xx") : "other"] += 1;

    const pathKey = `${bot.name}\u0000${redactPath(entry.path)}`;
    if (this.paths.has(pathKey) || this.paths.size < MAX_PATHS)
      this.paths.set(pathKey, (this.paths.get(pathKey) ?? 0) + 1);
    else this.pathsTruncated = true;
    const dayKey = `${entry.time.toISOString().slice(0, 10)}\u0000${bot.name}`;
    this.days.set(dayKey, (this.days.get(dayKey) ?? 0) + 1);
  }

  /** A user agent is only a claim. It is verified when the address is in the operator's
   * published ranges, and inconclusive when it cannot be tested fairly. */
  private identify(bot: LogBot, entry: LogEntry): Identity {
    const ranges = this.ranges?.byToken[bot.token];
    if (!ranges?.length) return "claimed";
    if (!entry.ip || !ipBytes(entry.ip)) return "inconclusive";
    if (ranges.some((range) => ipInRange(entry.ip!, range))) return "verified";
    const age = Math.abs(Date.parse(this.ranges!.snapshotDate) - entry.time.getTime());
    return age > STALE_DAYS * 86_400_000 ? "inconclusive" : "claimed";
  }

  result(): LogSummary {
    const split = (key: string) => key.split("\u0000") as [string, string];
    return {
      format: this.format,
      lines: this.lines,
      malformed: this.malformed,
      malformedLines: this.malformedLines,
      duplicates: this.duplicates,
      otherRequests: this.other,
      unknownBots: this.unknownBots,
      from: this.from === null ? null : new Date(this.from).toISOString(),
      to: this.to === null ? null : new Date(this.to).toISOString(),
      groups: [...this.groups.values()].sort((a, b) => b.requests - a.requests),
      paths: [...this.paths]
        .map(([key, requests]) => ({ bot: split(key)[0], path: split(key)[1], requests }))
        .sort((a, b) => b.requests - a.requests || a.path.localeCompare(b.path))
        .slice(0, 200),
      pathsTruncated: this.pathsTruncated,
      days: [...this.days]
        .map(([key, requests]) => ({ day: split(key)[0], bot: split(key)[1], requests }))
        .sort((a, b) => a.day.localeCompare(b.day) || a.bot.localeCompare(b.bot)),
      rangesDate: this.ranges?.snapshotDate ?? null,
    };
  }
}

/** Reads a stream line by line, so memory use follows the longest line, not the file size. */
export async function analyzeStream(
  stream: ReadableStream<Uint8Array>,
  analyzer: LogAnalyzer,
  options: { signal?: AbortSignal; onProgress?: (bytes: number) => void } = {},
): Promise<LogSummary> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  let bytes = 0;
  try {
    for (;;) {
      options.signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      rest += decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      // A log line is never this long. Drop it instead of buffering an arbitrary binary file.
      if (rest.length > 200_000) rest = "";
      for (const line of lines) analyzer.push(line);
      options.onProgress?.(bytes);
    }
    rest += decoder.decode();
    if (rest) analyzer.push(rest);
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  return analyzer.result();
}
