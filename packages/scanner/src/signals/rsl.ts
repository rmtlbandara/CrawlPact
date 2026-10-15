import { parseXml, childElements, textContent, attributeValue } from "./xml";
import type { XmlElement } from "./xml";
import { findExtensionDirectives, isWildcardGroup } from "@crawlpact/robots";
import type { ParsedRobots } from "@crawlpact/robots";

/**
 * Bounded RSL (Really Simple Licensing) discovery and validation (SRS
 * §19.2). RSL is a machine-readable declaration, never technical
 * enforcement — this module only reports what is declared.
 *
 * BEST-EFFORT NOTICE: RSL is an emerging specification. This parser
 * recognises the commonly-documented `<license>` / `permits` / `prohibits`
 * / `payment` element shape via lenient regex extraction (not a full XML
 * parser, to avoid an XML-parsing dependency for a bounded, best-effort
 * read) and preserves anything it doesn't recognise as an "unsupported
 * element" rather than discarding it. Re-verify element names against the
 * current specification (rslstandard.org) before relying on this for a
 * precision claim.
 */
export type RslDeclaration = {
  discovered: boolean;
  permits: string[];
  prohibits: string[];
  paymentTerms: string[];
  unsupportedElements: string[];
  issues: string[];
  /** Phase 11 (§13.1): true if the input exceeded MAX_RSL_SCAN_BYTES and was
   * cut before parsing — matches html-signals.ts's/robots parser's own
   * pre-parse-bound pattern (§4.3/§13.3), the one resource type that
   * previously had no explicit bound before this phase. */
  truncated: boolean;
};

const KNOWN_ELEMENTS = new Set(["license", "permits", "prohibits", "payment", "copyright"]);

/** Phase 11 (§13.1): the persisted-snapshot cap is already 100,000 bytes
 * (persist-scan.ts) and the fetch cap is 2 MiB (safe-fetch.ts) — this is a
 * dedicated pre-parse bound for the regex extraction below specifically,
 * matching the pattern already used for robots.txt (512,000 bytes) and HTML
 * (200,000 bytes). RSL was previously the one resource type scanned with no
 * bound of its own, forcing a worst-case full-2 MiB regex scan on a large or
 * malformed rsl.xml. */
export const MAX_RSL_SCAN_BYTES = 200_000;

function extractTagNames(xml: string): string[] {
  const pattern = /<([a-zA-Z][\w-]*)[ >/]/g;
  const names = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    names.add(match[1]!.toLowerCase());
  }
  return [...names];
}

function extractElementTextValues(xml: string, tagName: string): string[] {
  const pattern = new RegExp(`<${tagName}[^>]*>([^<]*)</${tagName}>`, "gi");
  const values: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    const value = match[1]!.trim();
    if (value.length > 0) values.push(value);
  }
  return values;
}

export function parseRsl(xmlText: string): RslDeclaration {
  const truncated = xmlText.length > MAX_RSL_SCAN_BYTES;
  const bounded = xmlText.slice(0, MAX_RSL_SCAN_BYTES);
  const issues: string[] = [];
  const hasLicenseElement = /<license[\s>]/i.test(bounded);

  if (!hasLicenseElement) {
    return {
      discovered: false,
      permits: [],
      prohibits: [],
      paymentTerms: [],
      unsupportedElements: [],
      issues: ["No RSL <license> element was found."],
      truncated,
    };
  }

  const allTags = extractTagNames(bounded);
  const unsupportedElements = allTags.filter((tag) => !KNOWN_ELEMENTS.has(tag));

  if (truncated) {
    issues.push(
      "This document was larger than the bounded scan limit — analysis reflects only the first portion.",
    );
  }

  return {
    discovered: true,
    permits: extractElementTextValues(bounded, "permits"),
    prohibits: extractElementTextValues(bounded, "prohibits"),
    paymentTerms: extractElementTextValues(bounded, "payment"),
    unsupportedElements,
    issues,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// RSL 1.0 validation and discovery (ruleset 2026.10.1+)
// ---------------------------------------------------------------------------
//
// Specification: RSL 1.0 (RSL-SPEC-1.0, published 2025-12-10,
// https://rslstandard.org/rsl) with its errata through 2026-08-07
// (https://rslstandard.org/rsl/errata), both re-read 2026-10-15. Applied
// errata: 2026-01-16 (consolidated usage/user vocabularies, robots.txt group
// association), 2026-06-12 (<reporting>), 2026-08-07 (unrecognised extension
// elements are ignored for Core evaluation). The 2026-02-19 revalidation
// clarification is reflected by reporting `max-age` (default 30 days).
//
// Scope: declarative validation and discovery only. CrawlPact never obtains
// licences, executes payments, calls an OLP licence server, or decrypts EMS
// content, and an RSL declaration is never technical enforcement.

export const RSL_NAMESPACE = "https://rslstandard.org/rsl";
export const RSL_MEDIA_TYPE = "application/rsl+xml";
export const RSL_LEGACY_WELL_KNOWN_PATH = "/.well-known/rsl.xml";

export const RSL_USAGE_VOCABULARY = [
  "all",
  "ai-all",
  "ai-train",
  "ai-input",
  "ai-index",
  "search",
] as const;
export const RSL_USER_VOCABULARY = [
  "commercial",
  "non-commercial",
  "education",
  "government",
  "personal",
] as const;
const PAYMENT_TYPES = new Set([
  "purchase",
  "subscription",
  "training",
  "crawl",
  "use",
  "contribution",
  "attribution",
  "free",
]);
const REPORTING_TYPES = new Set(["telemetry", "provenance", "audit"]);
const LEGAL_TYPES = new Set(["warranty", "disclaimer", "attestation", "contact", "proof"]);
const LEGAL_WARRANTY = new Set([
  "ownership",
  "authority",
  "no-infringement",
  "privacy-consent",
  "no-malware",
]);
const LEGAL_DISCLAIMER = new Set(["as-is", "no-warranty", "no-liability", "no-indemnity"]);
const CONTENT_CHILDREN = new Set(["license", "schema", "alternate", "copyright", "terms"]);
const LICENSE_CHILDREN = new Set(["permits", "prohibits", "payment", "reporting", "legal"]);
const PAYMENT_CHILDREN = new Set(["standard", "custom", "amount", "accepts"]);
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export type RslDiagnostic = {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  line: number | null;
};

/** The four core usages a report summarises, in display order. */
export const RSL_SUMMARY_USAGES = ["search", "ai-index", "ai-input", "ai-train"] as const;
export type RslSummaryUsage = (typeof RSL_SUMMARY_USAGES)[number];

/**
 * - `permitted`: an allow-list (`permits type="usage"`) includes it and no prohibition applies.
 * - `prohibited`: a prohibition names it (directly, or via `ai-all` / `all`).
 * - `not_permitted`: an allow-list exists but does not include it.
 * - `unspecified`: no usage terms in this licence.
 */
export type RslUsageStatus = "permitted" | "prohibited" | "not_permitted" | "unspecified";

export type RslLicenseSummary = {
  line: number;
  permits: { usage: string[]; user: string[]; geo: string[] };
  prohibits: { usage: string[]; user: string[]; geo: string[] };
  usage: Record<RslSummaryUsage, RslUsageStatus>;
  payment: Array<{
    type: string;
    standard: string | null;
    custom: string | null;
    amount: string | null;
    currency: string | null;
  }>;
  reporting: Array<{ type: string; profile: string | null }>;
};

export type RslContentSummary = {
  url: string;
  line: number;
  licenseServer: string | null;
  encrypted: boolean;
  lastmod: string | null;
  terms: string | null;
  licenses: RslLicenseSummary[];
};

export type RslValidation = {
  /** Root `<rsl>` element present (namespace correct or not). */
  isRslDocument: boolean;
  namespace: string | null;
  /** True when no error-severity diagnostic was raised. */
  conformant: boolean;
  maxAgeDays: number;
  contents: RslContentSummary[];
  diagnostics: RslDiagnostic[];
  truncated: boolean;
};

function usageStatus(
  term: RslSummaryUsage,
  permits: string[] | null,
  prohibits: string[],
): RslUsageStatus {
  const covers = (list: string[]) =>
    list.includes(term) || list.includes("all") || (term !== "search" && list.includes("ai-all"));
  if (covers(prohibits)) return "prohibited";
  if (permits === null) return "unspecified";
  return covers(permits) ? "permitted" : "not_permitted";
}

function isAbsoluteUrl(value: string, httpsOnly = false): boolean {
  try {
    const url = new URL(value);
    return httpsOnly
      ? url.protocol === "https:"
      : url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validates one RSL document against RSL 1.0 Core. Pure; never fetches the
 * URLs it reads (licence servers, standard licences, schemas).
 * `allowEmptyContentUrl` is true only for inline HTML associations, the one
 * discovery mechanism CrawlPact reads where an empty `url` is permitted.
 */
export function validateRsl(
  xmlText: string,
  options: { allowEmptyContentUrl?: boolean } = {},
): RslValidation {
  const truncated = xmlText.length > MAX_RSL_SCAN_BYTES;
  const diagnostics: RslDiagnostic[] = [];
  const add = (
    severity: RslDiagnostic["severity"],
    code: string,
    message: string,
    line: number | null = null,
  ) => diagnostics.push({ severity, code, message, line });
  const base: RslValidation = {
    isRslDocument: false,
    namespace: null,
    conformant: false,
    maxAgeDays: 30,
    contents: [],
    diagnostics,
    truncated,
  };

  if (truncated) {
    add(
      "error",
      "TRUNCATED",
      `The document is larger than the ${MAX_RSL_SCAN_BYTES}-byte bounded read limit, so it was not evaluated.`,
    );
    return base;
  }
  const parsed = parseXml(xmlText);
  if (!parsed.ok) {
    add("error", "NOT_WELL_FORMED", `The document is not well-formed XML: ${parsed.error}`);
    return base;
  }
  const root = parsed.root;
  if (root.localName !== "rsl") {
    add("error", "NOT_RSL", `The root element is <${root.qName}>, not <rsl>.`, root.line);
    return base;
  }
  base.isRslDocument = true;
  base.namespace = root.namespace;
  if (root.namespace !== RSL_NAMESPACE) {
    add(
      "error",
      "WRONG_NAMESPACE",
      root.namespace
        ? `The <rsl> element's namespace is "${root.namespace}". RSL 1.0 requires "${RSL_NAMESPACE}"; documents are identified by namespace, so this one is not evaluated as RSL 1.0 (it may follow an earlier draft).`
        : `The <rsl> element declares no namespace. RSL 1.0 requires xmlns="${RSL_NAMESPACE}".`,
      root.line,
    );
    return base;
  }
  if (root.prefix !== null) {
    add(
      "warning",
      "PREFIXED_ROOT",
      "RSL 1.0 says the RSL namespace should be the default namespace; a prefix is used here.",
      root.line,
    );
  }

  const maxAge = attributeValue(root, "max-age");
  if (maxAge !== null) {
    if (/^[1-9][0-9]*$/.test(maxAge)) base.maxAgeDays = Number(maxAge);
    else
      add(
        "error",
        "INVALID_MAX_AGE",
        `max-age="${maxAge}" must be a positive whole number of days.`,
        root.line,
      );
  }

  const isRsl = (el: XmlElement) => el.namespace === RSL_NAMESPACE;
  const foreignIgnored = (el: XmlElement) =>
    add(
      "info",
      "EXTENSION_IGNORED",
      `<${el.qName}> is outside the RSL namespace and is ignored for RSL Core evaluation.`,
      el.line,
    );
  const unknownRsl = (el: XmlElement, parent: string) =>
    add(
      "error",
      "UNKNOWN_ELEMENT",
      `<${el.qName}> is not an RSL 1.0 element inside <${parent}>, which makes the document non-conformant.`,
      el.line,
    );

  const contentEls: XmlElement[] = [];
  for (const child of childElements(root)) {
    if (!isRsl(child)) foreignIgnored(child);
    else if (child.localName === "content") contentEls.push(child);
    else unknownRsl(child, "rsl");
  }
  if (contentEls.length === 0)
    add("error", "NO_CONTENT", "The document has no <content> element.", root.line);

  for (const contentEl of contentEls) {
    const url = attributeValue(contentEl, "url");
    const server = attributeValue(contentEl, "server");
    const encrypted = attributeValue(contentEl, "encrypted");
    const lastmod = attributeValue(contentEl, "lastmod");
    if (url === null)
      add("error", "CONTENT_URL_MISSING", "<content> requires a url attribute.", contentEl.line);
    else if (url === "" && !options.allowEmptyContentUrl) {
      add(
        "error",
        "CONTENT_URL_EMPTY",
        'An empty url="" is only allowed for inline and embedded associations, not a linked RSL file.',
        contentEl.line,
      );
    }
    if (server !== null) {
      if (!isAbsoluteUrl(server, true))
        add(
          "error",
          "INVALID_SERVER",
          `server="${server}" must be an absolute HTTPS URL.`,
          contentEl.line,
        );
      if (!url)
        add(
          "error",
          "SERVER_WITHOUT_URL",
          "A licence server requires a non-empty content url.",
          contentEl.line,
        );
    }
    if (encrypted !== null && encrypted !== "true" && encrypted !== "false") {
      add(
        "error",
        "INVALID_ENCRYPTED",
        `encrypted="${encrypted}" must be lowercase "true" or "false".`,
        contentEl.line,
      );
    }
    if (lastmod !== null && !RFC3339.test(lastmod)) {
      add(
        "warning",
        "INVALID_LASTMOD",
        `lastmod="${lastmod}" is not an RFC 3339 timestamp.`,
        contentEl.line,
      );
    }

    const summary: RslContentSummary = {
      url: url ?? "",
      line: contentEl.line,
      licenseServer: server,
      encrypted: encrypted === "true",
      lastmod,
      terms: null,
      licenses: [],
    };

    for (const child of childElements(contentEl)) {
      if (!isRsl(child)) {
        foreignIgnored(child);
        continue;
      }
      if (!CONTENT_CHILDREN.has(child.localName)) {
        unknownRsl(child, "content");
        continue;
      }
      if (child.localName === "terms") summary.terms = textContent(child) || null;
      if (child.localName === "copyright") {
        const type = attributeValue(child, "type");
        if (type !== null && type !== "person" && type !== "organization") {
          add(
            "warning",
            "INVALID_COPYRIGHT_TYPE",
            `copyright type="${type}" should be "person" or "organization".`,
            child.line,
          );
        }
      }
      if (child.localName !== "license") continue;

      const license: RslLicenseSummary = {
        line: child.line,
        permits: { usage: [], user: [], geo: [] },
        prohibits: { usage: [], user: [], geo: [] },
        usage: {
          search: "unspecified",
          "ai-index": "unspecified",
          "ai-input": "unspecified",
          "ai-train": "unspecified",
        },
        payment: [],
        reporting: [],
      };
      let hasUsagePermits = false;
      const seenTermTypes = new Set<string>();
      const seenLegal = new Set<string>();

      for (const term of childElements(child)) {
        if (!isRsl(term)) {
          foreignIgnored(term);
          continue;
        }
        if (!LICENSE_CHILDREN.has(term.localName)) {
          unknownRsl(term, "license");
          continue;
        }
        if (term.localName === "permits" || term.localName === "prohibits") {
          const type = attributeValue(term, "type");
          if (type !== "usage" && type !== "user" && type !== "geo") {
            add(
              "error",
              "INVALID_TERM_TYPE",
              `<${term.localName}> needs type="usage", "user" or "geo" (found ${type === null ? "none" : `"${type}"`}).`,
              term.line,
            );
            continue;
          }
          const key = `${term.localName}:${type}`;
          if (seenTermTypes.has(key)) {
            add(
              "error",
              "DUPLICATE_TERM_TYPE",
              `A <license> may contain at most one <${term.localName} type="${type}">.`,
              term.line,
            );
          }
          seenTermTypes.add(key);
          const tokens = textContent(term).split(/\s+/).filter(Boolean);
          if (tokens.length === 0)
            add(
              "warning",
              "EMPTY_TERM",
              `<${term.localName} type="${type}"> lists no values.`,
              term.line,
            );
          const accepted: string[] = [];
          for (const token of tokens) {
            const vocab: readonly string[] | null =
              type === "usage"
                ? RSL_USAGE_VOCABULARY
                : type === "user"
                  ? RSL_USER_VOCABULARY
                  : null;
            if (vocab && !vocab.includes(token)) {
              add(
                "warning",
                "UNKNOWN_TOKEN",
                `"${token}" is not in the RSL 1.0 ${type} vocabulary and is ignored.`,
                term.line,
              );
              continue;
            }
            if (type === "geo" && !/^[A-Z]{2}$/.test(token)) {
              add(
                "warning",
                "INVALID_GEO",
                `"${token}" is not an uppercase ISO 3166-1 alpha-2 code.`,
                term.line,
              );
              continue;
            }
            accepted.push(token);
          }
          license[term.localName][type].push(...accepted);
          if (term.localName === "permits" && type === "usage") hasUsagePermits = true;
        }
        if (term.localName === "payment") {
          const type = attributeValue(term, "type");
          if (type === null || !PAYMENT_TYPES.has(type)) {
            add(
              "error",
              "INVALID_PAYMENT_TYPE",
              `<payment> type must be one of ${[...PAYMENT_TYPES].join(", ")} (found ${type === null ? "none" : `"${type}"`}).`,
              term.line,
            );
          }
          const entry = {
            type: type ?? "unknown",
            standard: null as string | null,
            custom: null as string | null,
            amount: null as string | null,
            currency: null as string | null,
          };
          for (const part of childElements(term)) {
            if (!isRsl(part)) {
              foreignIgnored(part);
              continue;
            }
            if (!PAYMENT_CHILDREN.has(part.localName)) {
              unknownRsl(part, "payment");
              continue;
            }
            const value = textContent(part);
            if (part.localName === "standard") entry.standard = value;
            if (part.localName === "custom") entry.custom = value;
            if (part.localName === "amount") {
              entry.amount = value;
              entry.currency = attributeValue(part, "currency");
              if (!entry.currency || !/^[A-Z]{3}$/.test(entry.currency)) {
                add(
                  "error",
                  "INVALID_CURRENCY",
                  "<amount> requires a currency attribute with an ISO 4217 code.",
                  part.line,
                );
              }
            }
            if (part.localName === "accepts" && attributeValue(part, "type") === null) {
              add(
                "error",
                "ACCEPTS_TYPE_MISSING",
                "<accepts> requires a type attribute.",
                part.line,
              );
            }
          }
          license.payment.push(entry);
        }
        if (term.localName === "reporting") {
          const type = attributeValue(term, "type");
          const profile = attributeValue(term, "profile");
          if (type === null || !REPORTING_TYPES.has(type)) {
            add(
              "error",
              "INVALID_REPORTING_TYPE",
              "<reporting> type must be telemetry, provenance or audit.",
              term.line,
            );
          }
          if (profile === null || !isAbsoluteUrl(profile)) {
            add(
              "error",
              "REPORTING_PROFILE_MISSING",
              "<reporting> requires an absolute profile URI.",
              term.line,
            );
          }
          const endpoint = attributeValue(term, "endpoint");
          if (endpoint !== null && !isAbsoluteUrl(endpoint, true)) {
            add(
              "error",
              "INVALID_REPORTING_ENDPOINT",
              "<reporting> endpoint must be an HTTPS URL.",
              term.line,
            );
          }
          license.reporting.push({ type: type ?? "unknown", profile });
        }
        if (term.localName === "legal") {
          const type = attributeValue(term, "type");
          if (type === null || !LEGAL_TYPES.has(type)) {
            add(
              "error",
              "INVALID_LEGAL_TYPE",
              "<legal> type must be warranty, disclaimer, attestation, contact or proof.",
              term.line,
            );
            continue;
          }
          if (seenLegal.has(type))
            add(
              "error",
              "DUPLICATE_LEGAL_TYPE",
              `A <license> may contain at most one <legal type="${type}">.`,
              term.line,
            );
          seenLegal.add(type);
          const tokens = textContent(term).split(/\s+/).filter(Boolean);
          const allowed =
            type === "warranty" ? LEGAL_WARRANTY : type === "disclaimer" ? LEGAL_DISCLAIMER : null;
          if (allowed) {
            for (const token of tokens) {
              if (!allowed.has(token))
                add(
                  "warning",
                  "UNKNOWN_LEGAL_VALUE",
                  `"${token}" is not a defined ${type} value.`,
                  term.line,
                );
            }
          }
          if (type === "attestation" && tokens.join("") !== "true" && tokens.join("") !== "false") {
            add(
              "error",
              "INVALID_ATTESTATION",
              '<legal type="attestation"> must be lowercase "true" or "false".',
              term.line,
            );
          }
        }
      }

      for (const usage of RSL_SUMMARY_USAGES) {
        license.usage[usage] = usageStatus(
          usage,
          hasUsagePermits ? license.permits.usage : null,
          license.prohibits.usage,
        );
      }
      for (const usage of license.permits.usage) {
        if (license.prohibits.usage.includes(usage)) {
          add(
            "info",
            "PROHIBITION_PRECEDENCE",
            `"${usage}" is both permitted and prohibited in the same licence; RSL gives the prohibition precedence.`,
            child.line,
          );
        }
      }
      if (license.payment.length === 0)
        license.payment.push({
          type: "free",
          standard: null,
          custom: null,
          amount: null,
          currency: null,
        });
      summary.licenses.push(license);
    }
    if (summary.licenses.length === 0)
      add("error", "NO_LICENSE", "<content> has no <license> element.", contentEl.line);
    if (server !== null) {
      add(
        "info",
        "LICENSE_SERVER",
        `${url || "This content"} requires obtaining a licence from ${server} before access. CrawlPact reports this and never contacts licence servers.`,
        contentEl.line,
      );
    }
    base.contents.push(summary);
  }

  base.conformant = !diagnostics.some((d) => d.severity === "error");
  return base;
}

/** Legacy-compatible flattening for the report contract's original fields. */
export function rslValidationToDeclaration(validation: RslValidation): RslDeclaration {
  const permits: string[] = [];
  const prohibits: string[] = [];
  const paymentTerms: string[] = [];
  for (const content of validation.contents) {
    for (const license of content.licenses) {
      for (const type of ["usage", "user", "geo"] as const) {
        if (license.permits[type].length)
          permits.push(`${type}: ${license.permits[type].join(" ")}`);
        if (license.prohibits[type].length)
          prohibits.push(`${type}: ${license.prohibits[type].join(" ")}`);
      }
      for (const payment of license.payment) paymentTerms.push(payment.type);
    }
  }
  return {
    discovered: validation.isRslDocument && validation.contents.length > 0,
    permits,
    prohibits,
    paymentTerms: [...new Set(paymentTerms)],
    unsupportedElements: validation.diagnostics
      .filter((d) => d.code === "UNKNOWN_ELEMENT")
      .map((d) => d.message),
    issues: validation.diagnostics.filter((d) => d.severity !== "info").map((d) => d.message),
    truncated: validation.truncated,
  };
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

export type RslDiscoveryMethod =
  "robots_license" | "http_link" | "html_link" | "html_inline" | "legacy_well_known";

export type RslCandidate = {
  method: RslDiscoveryMethod;
  url: string | null;
  lineNumber: number | null;
  /** For robots.txt: which crawlers the association applies to. */
  appliesTo: "all_crawlers" | "named_crawlers";
  userAgents: string[];
};

export type RslDiscovery = {
  candidates: RslCandidate[];
  /** The association CrawlPact evaluates for crawlers in general. */
  selected: RslCandidate | null;
  issues: RslDiagnostic[];
};

function resolveUrl(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Parses an HTTP Link header (RFC 8288) for rel="license" type="application/rsl+xml". */
export function parseRslLinkHeader(header: string | null, baseUrl: string): string[] {
  if (!header) return [];
  const urls: string[] = [];
  const pattern = /<([^>]*)>([^,<]*)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(header)) !== null) {
    const params = match[2]!;
    const rel = /;\s*rel\s*=\s*"?([^";]+)"?/i.exec(params)?.[1]?.toLowerCase().split(/\s+/) ?? [];
    const type = /;\s*type\s*=\s*"?([^";]+)"?/i.exec(params)?.[1]?.trim().toLowerCase() ?? null;
    if (!rel.includes("license") || type !== RSL_MEDIA_TYPE) continue;
    const resolved = resolveUrl(match[1]!.trim(), baseUrl);
    if (resolved) urls.push(resolved);
  }
  return urls;
}

/**
 * Collects every RSL association CrawlPact can see and selects the one that
 * applies to crawlers in general, following RSL 1.0 §4: a robots.txt
 * `License` in the `User-agent: *` group overrides global `License` lines;
 * group-scoped lines for named crawlers are reported but apply only to
 * those crawlers. Then the homepage HTTP `Link` header, then an HTML
 * `<link>`, then an inline `<script>`. `/.well-known/rsl.xml` is not an
 * RSL 1.0 discovery location; it is only checked as a legacy fallback.
 */
export function discoverRsl(input: {
  robots: ParsedRobots | null;
  linkHeader: string | null;
  htmlLinks: string[];
  inlineRsl: string | null;
  baseUrl: string;
}): RslDiscovery {
  const candidates: RslCandidate[] = [];
  const issues: RslDiagnostic[] = [];

  if (input.robots) {
    const lines = findExtensionDirectives(input.robots, "license");
    const wildcardLines = lines.filter(
      (l) => l.scope.kind === "group" && isWildcardGroup(l.scope.userAgents),
    );
    const globalLines = lines.filter((l) => l.scope.kind === "global");
    const general = wildcardLines.length > 0 ? wildcardLines : globalLines;
    for (const line of lines) {
      const absolute = isAbsoluteUrl(line.value);
      if (!absolute) {
        issues.push({
          severity: "warning",
          code: "LICENSE_NOT_ABSOLUTE",
          message: `robots.txt line ${line.lineNumber}: "License: ${line.value}" — RSL 1.0 requires an absolute URI, so this line is ignored.`,
          line: line.lineNumber,
        });
        continue;
      }
      const applies = general.includes(line);
      if (line.scope.kind === "global" && wildcardLines.length > 0) {
        issues.push({
          severity: "info",
          code: "GLOBAL_OVERRIDDEN",
          message: `robots.txt line ${line.lineNumber}: a global License line is overridden for crawlers using the User-agent: * group, which declares its own License.`,
          line: line.lineNumber,
        });
      }
      candidates.push({
        method: "robots_license",
        url: line.value,
        lineNumber: line.lineNumber,
        appliesTo: applies ? "all_crawlers" : "named_crawlers",
        userAgents: line.scope.kind === "group" ? line.scope.userAgents : [],
      });
    }
  }
  for (const url of parseRslLinkHeader(input.linkHeader, input.baseUrl)) {
    candidates.push({
      method: "http_link",
      url,
      lineNumber: null,
      appliesTo: "all_crawlers",
      userAgents: [],
    });
  }
  for (const href of input.htmlLinks) {
    if (!isAbsoluteUrl(href)) {
      issues.push({
        severity: "warning",
        code: "HTML_LINK_NOT_ABSOLUTE",
        message: `The homepage <link rel="license" type="${RSL_MEDIA_TYPE}"> href "${href}" is not an absolute URL, which RSL 1.0 requires.`,
        line: null,
      });
      continue;
    }
    candidates.push({
      method: "html_link",
      url: href,
      lineNumber: null,
      appliesTo: "all_crawlers",
      userAgents: [],
    });
  }
  if (input.inlineRsl !== null) {
    candidates.push({
      method: "html_inline",
      url: null,
      lineNumber: null,
      appliesTo: "all_crawlers",
      userAgents: [],
    });
  }

  const selected = candidates.find((c) => c.appliesTo === "all_crawlers") ?? null;
  return { candidates, selected, issues };
}
