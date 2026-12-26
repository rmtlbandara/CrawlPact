import type { CheckOutcome, IssueChange } from "@crawlpact/readiness";

export type Issue = {
  id: string;
  label: string;
  outcome: CheckOutcome;
  blocker: boolean;
  summary: string;
};
export type Readiness = {
  observedAt: string;
  modelVersion: string;
  score:
    | { state: "scored"; value: number; coveragePercent: number }
    | { state: "withheld"; reasons: string[]; coveragePercent: number };
  issues: Issue[];
  limitations: string[];
};
export type Site = {
  id: string;
  name: string;
  origin: string;
  policyScore: number | null;
  lastScanAt: string | null;
};
export type SiteResult = Omit<Site, "lastScanAt"> & { readiness: Readiness | null };
export type ScanResult = {
  scanId: string;
  status: string;
  readiness: Readiness | null;
  changes: (IssueChange & { blocker: boolean })[] | null;
};

/** `invalid`: the setup is wrong and a retry cannot help. `unavailable`: no answer, try later. */
export class GuardError extends Error {
  constructor(
    readonly kind: "invalid" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

export type Env = Record<string, string | undefined>;
const DEFAULT_URL = "https://app.crawlpact.com";

function baseUrl(env: Env): string {
  const raw = env.CRAWLPACT_URL || DEFAULT_URL;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const local = url && ["localhost", "127.0.0.1"].includes(url.hostname);
  // The token goes to this address, so plain HTTP is only for a local test server.
  if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && local)))
    throw new GuardError("invalid", "CRAWLPACT_URL must start with https://.");
  return url.origin;
}

export async function call<T>(
  env: Env,
  path: string,
  method: "GET" | "POST" = "GET",
  request: typeof fetch = fetch,
): Promise<T> {
  const token = env.CRAWLPACT_TOKEN;
  if (!token)
    throw new GuardError(
      "invalid",
      "Set CRAWLPACT_TOKEN. Make a token in CrawlPact under Settings, Integrations.",
    );
  let response: Response;
  try {
    response = await request(`${baseUrl(env)}/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(method === "POST" ? 120_000 : 30_000),
    });
  } catch (error) {
    if (error instanceof GuardError) throw error;
    throw new GuardError("unavailable", "CrawlPact did not answer.");
  }
  const body = (await response.json().catch(() => null)) as {
    ok: boolean;
    data?: T;
    error?: { message: string };
  } | null;
  if (response.ok && body?.ok) return body.data as T;
  const message = body?.error?.message ?? `CrawlPact answered with HTTP ${response.status}.`;
  const retry = response.status === 429 || response.status >= 500;
  throw new GuardError(retry ? "unavailable" : "invalid", message);
}

/** Finds a saved site by id, address or host name. */
export async function findSite(env: Env, wanted: string, request?: typeof fetch): Promise<Site> {
  const sites = await call<Site[]>(env, "/sites", "GET", request);
  const host = (value: string) =>
    value
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
  const site =
    sites.find((s) => s.id === wanted) ?? sites.find((s) => host(s.origin) === host(wanted));
  if (!site) throw new GuardError("invalid", `${wanted} is not a saved site in this account.`);
  return site;
}
