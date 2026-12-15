import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { routeModulePaths } from "../e2e/global-setup";

// The Playwright global setup loads every route module once, serially, before any test runs, so
// that a server-side dependency Vite has not pre-bundled is discovered before the first test
// rather than mid-suite (RISK-038; main CI run 49466468107). That only works if the route list
// really covers every route module, so the file-to-URL mapping is pinned here.

const root = mkdtempSync(join(tmpdir(), "warmup-routes-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function file(path: string, content = "---\n---\n") {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

describe("routeModulePaths", () => {
  it("maps page and endpoint files to GET-able paths, skipping non-routes", () => {
    file("index.astro");
    file("about.astro");
    file("app/groups/[groupId].astro");
    file("app/groups/[groupId]/client-report.astro");
    file("api/groups/[groupId]/client-shares/index.ts", "export const POST = () => {};");
    file("api/notifications/unread-count.ts", "export const GET = async () => {};");
    file("api/auth/logout.ts", "export async function POST() {}");
    file("feed/[token].xml.ts", "export const GET = () => {};");
    file("logo/[...key].ts", "export const GET = () => {};");
    file("api/helpers.ts", "export const prerender = false;\nexport function helper() {}");
    file("api/session.test.ts", "export const GET = () => {};");
    file("_partials/header.astro");
    file("_shared.ts", "export const GET = () => {};");
    file("notes.md", "# not a route");

    expect(routeModulePaths(root)).toEqual([
      "/",
      "/about",
      "/api/auth/logout",
      "/api/groups/warmup0000/client-shares",
      "/api/notifications/unread-count",
      "/app/groups/warmup0000",
      "/app/groups/warmup0000/client-report",
      "/feed/warmup0000.xml",
      "/logo/warmup0000",
    ]);
  });

  it("covers the real route modules involved in the CI failure", () => {
    const paths = routeModulePaths();
    expect(paths).toEqual(
      expect.arrayContaining([
        "/app/groups/warmup0000",
        "/api/groups/warmup0000/summary",
        "/api/groups/warmup0000/client-shares",
        "/shared/group/warmup0000",
        "/audit",
        "/api/audit",
      ]),
    );
    expect(paths.length).toBeGreaterThan(200);
    expect(paths.every((path) => path.startsWith("/") && !/[[\]]/.test(path))).toBe(true);
  });
});
