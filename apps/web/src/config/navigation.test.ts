import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PUBLIC_NAV, isCurrentPublicSection, isCurrentPublicGroup } from "./public-nav";
import { APP_NAV, isAppNavItemActive } from "./app-nav";
import { ADMIN_NAV, isAdminNavActive } from "./admin-nav";

/**
 * Phase 1 UI overhaul (2026-10-01): the three navigation configs are the only source for desktop
 * and mobile navigation, so these tests guard what a visual change could silently break — a link
 * to a route that does not exist, a non-canonical public href (an avoidable redirect hop on every
 * page), an SRS §9.6 destination dropping out of the public header, or an admin page with no way
 * to reach it.
 */
const pagesDir = fileURLToPath(new URL("../pages", import.meta.url));
const contentDir = fileURLToPath(new URL("../content", import.meta.url));

function pageExists(href: string): boolean {
  const path = href.split("#")[0]!.replace(/\/$/, "");
  if (path === "") return existsSync(join(pagesDir, "index.astro"));
  const candidates = [`${path}.astro`, `${path}/index.astro`].map((p) => join(pagesDir, p));
  if (candidates.some((candidate) => existsSync(candidate))) return true;
  // Collection routes: /for/<slug>, /guides/<slug> etc. resolve through a [slug] template.
  const [, section, slug] = path.split("/");
  const collection = {
    for: "verticals",
    guides: "guides",
    crawlers: "crawlers",
    platforms: "platforms",
  }[section ?? ""];
  return Boolean(collection && slug && existsSync(join(contentDir, collection, `${slug}.md`)));
}

const publicLinks = PUBLIC_NAV.flatMap((entry) =>
  entry.kind === "link"
    ? [{ label: entry.label, href: entry.href }]
    : entry.columns.flatMap((column) => column.links),
);

describe("PUBLIC_NAV", () => {
  it.each(publicLinks.map((link) => [link.label, link.href]))(
    "%s (%s) is a canonical trailing-slash route that exists",
    (_label, href) => {
      expect(href.startsWith("/")).toBe(true);
      expect(href.endsWith("/")).toBe(true);
      expect(pageExists(href)).toBe(true);
    },
  );

  it("keeps every SRS §9.6 primary destination in the primary navigation", () => {
    const labels = new Set([
      ...PUBLIC_NAV.map((entry) => entry.label),
      ...publicLinks.map((link) => link.label),
    ]);
    for (const required of [
      "Product",
      "Free tools",
      "AI crawlers",
      "Guides",
      "Pricing",
      "Methodology",
    ]) {
      expect(labels.has(required), required).toBe(true);
    }
  });

  it("stays at five top-level entries (the scalability goal of the redesign)", () => {
    expect(PUBLIC_NAV).toHaveLength(5);
  });

  it("marks sections by path segment, never by a bare prefix collision", () => {
    expect(isCurrentPublicSection("/guides/", "/guides/robots-txt-syntax-basics/")).toBe(true);
    expect(isCurrentPublicSection("/research/", "/researchers/")).toBe(false);
    expect(isCurrentPublicSection("/", "/")).toBe(false);
    const resources = PUBLIC_NAV.find((entry) => entry.label === "Resources")!;
    expect(isCurrentPublicGroup(resources, "/insights/indexnow-vs-xml-sitemaps/")).toBe(true);
    expect(isCurrentPublicGroup(resources, "/pricing/")).toBe(false);
    expect(isCurrentPublicGroup(resources, "/compare/tollbit/")).toBe(true);
  });

  it("lists Compare once, under Resources → Learn, in canonical form (desktop and mobile share it)", () => {
    const resources = PUBLIC_NAV.find((entry) => entry.label === "Resources")!;
    if (resources.kind !== "group") throw new Error("Resources must be a group");
    const learn = resources.columns.find((column) => column.heading === "Learn")!;
    expect(learn.links.map((link) => link.href)).toContain("/compare/");
    const all = PUBLIC_NAV.flatMap((entry) =>
      entry.kind === "link"
        ? [entry.href]
        : entry.columns.flatMap((c) => c.links.map((l) => l.href)),
    );
    expect(all.filter((href) => href === "/compare/")).toHaveLength(1);
  });
});

describe("APP_NAV", () => {
  const items = APP_NAV.flatMap((group) => group.items);

  it.each(items.map((item) => [item.label, item.href]))("%s (%s) exists", (_label, href) => {
    expect(pageExists(href)).toBe(true);
  });

  it("marks Overview only on /app itself", () => {
    const overview = items.find((item) => item.href === "/app")!;
    expect(isAppNavItemActive(overview, "/app")).toBe(true);
    expect(isAppNavItemActive(overview, "/app/domains")).toBe(false);
    const domains = items.find((item) => item.href === "/app/domains")!;
    expect(isAppNavItemActive(domains, "/app/domains/abc/compare/1/2")).toBe(true);
  });
});

describe("ADMIN_NAV", () => {
  const links = ADMIN_NAV.flatMap((group) => group.links);

  it.each(links.map((link) => [link.label, link.href]))("%s (%s) exists", (_label, href) => {
    expect(pageExists(href)).toBe(true);
  });

  it("links every top-level Super Admin page (no orphaned admin route)", () => {
    const adminDir = join(pagesDir, "admin");
    const routes: string[] = [];
    function walk(dir: string, prefix: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(dir, entry.name), `${prefix}/${entry.name}`);
        else if (entry.name.endsWith(".astro") && !entry.name.startsWith("[")) {
          routes.push(
            entry.name === "index.astro" ? prefix : `${prefix}/${entry.name.replace(".astro", "")}`,
          );
        }
      }
    }
    walk(adminDir, "/admin");
    const linked = new Set(links.map((link) => link.href));
    for (const route of routes) expect(linked.has(route), route).toBe(true);
  });

  it("marks nested detail routes under their section", () => {
    expect(isAdminNavActive("/admin/users", "/admin/users/u_123")).toBe(true);
    expect(isAdminNavActive("/admin", "/admin/users")).toBe(false);
  });
});

describe("og:image references", () => {
  const publicOg = fileURLToPath(new URL("../../public", import.meta.url));
  const sources: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(astro|ts)$/.test(entry.name) && !entry.name.endsWith(".test.ts"))
        sources.push(full);
    }
  }
  walk(pagesDir);
  const references = [
    ...new Set(
      sources.flatMap((file) =>
        [...readFileSync(file, "utf-8").matchAll(/ogImage="(\/og\/[^"]+)"/g)].map((m) => m[1]!),
      ),
    ),
  ];

  it("finds the literal references (guards the scan itself)", () => {
    expect(references.length).toBeGreaterThan(5);
  });

  // Covers SSR pages (/for/*, /pricing/, /research/*) that the build-time rendered validator
  // cannot see — the gap that let /og/for.png 404 in production (RISK-042).
  it.each(references.map((reference) => [reference]))(
    "%s exists in apps/web/public",
    (reference) => {
      expect(existsSync(join(publicOg, reference))).toBe(true);
    },
  );
});
