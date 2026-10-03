import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Asserts on the actual source of `SiteFooter.astro` — Phase 3 requires every public page to
 * provide discoverable links to About, Contact, Privacy, Terms, Security, and Status (among
 * others). No Astro component-rendering harness exists in this repo (see
 * `apps/web/src/lib/robots-txt.test.ts` for the same source-inspection approach used elsewhere),
 * so this guards against the footer regressing to omit a required trust link.
 *
 * Hrefs assert the canonical trailing-slash form (Phase 20,
 * docs/baseline/2026-09-07-phase20/CANONICAL_URL_CONTRACT.md) — a bare href here would cost every
 * page-load an avoidable redirect hop through the sitewide footer.
 */
describe("SiteFooter.astro required trust links", () => {
  const footerPath = fileURLToPath(new URL("./SiteFooter.astro", import.meta.url));
  const content = readFileSync(footerPath, "utf-8");

  it.each([
    "/about/",
    "/contact/",
    "/privacy/",
    "/terms/",
    "/acceptable-use/",
    "/security/",
    "/status/",
  ])("links to %s", (href) => {
    expect(content).toContain(`href: "${href}"`);
  });
});

describe("SiteFooter.astro Resources column (Insights Phase 1)", () => {
  const content = readFileSync(
    fileURLToPath(new URL("./SiteFooter.astro", import.meta.url)),
    "utf-8",
  );

  it("links to the Insights hub in its canonical form, next to Guides", () => {
    expect(content).toContain('{ label: "Insights", href: "/insights/" }');
    expect(content.indexOf('href: "/insights/"')).toBeGreaterThan(
      content.indexOf('href: "/guides/"'),
    );
  });

  it("links to the /compare/ hub in its canonical form", () => {
    expect(content).toContain('{ label: "Compare", href: "/compare/" }');
  });
});
