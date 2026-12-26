import { execFile, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator } from "./helpers/webauthn";
import { registerNewAccount } from "./helpers/auth";
import { setPlan } from "./helpers/admin-db";

const ORIGIN = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:4321";
// A copy in an empty folder proves that the download runs without this repository.
const dir = mkdtempSync(join(tmpdir(), "crawlpact-"));
const guard = join(dir, "crawlpact.mjs");
copyFileSync("apps/web/public/downloads/crawlpact-1.0.0.mjs", guard);

const cli = (args: string[], env: Record<string, string> = {}) =>
  new Promise<{ code: number; out: string }>((resolve) =>
    execFile(
      process.execPath,
      [guard, ...args],
      { cwd: dir, env: { ...env } },
      (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr }),
    ),
  );

test("the downloaded guard and MCP server read a real account until the token is stopped", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "WebAuthn is Chromium-only.");
  await addVirtualAuthenticator(page);
  await registerNewAccount(page, `Guard ${Date.now()}`);
  await setPlan(page, "pro");
  const post = (path: string, data: object) =>
    page.request.post(path, { headers: { Origin: ORIGIN }, data });
  expect((await post("/api/domains", { target: "guard-e2e.example.com" })).ok()).toBe(true);
  const made = await (
    await post("/api/growth/tokens", { name: "CI", scopes: ["read"], days: 30 })
  ).json();
  const env = { CRAWLPACT_TOKEN: made.data.token as string, CRAWLPACT_URL: ORIGIN };

  const sites = await cli(["sites"], env);
  expect(sites.code, sites.out).toBe(0);
  expect(sites.out).toContain("guard-e2e.example.com");
  // No scan has run, so there is no evidence. Advisory by default, a failure only when asked.
  expect((await cli(["live", "guard-e2e.example.com"], env)).code).toBe(0);
  expect((await cli(["live", "guard-e2e.example.com", "--enforce"], env)).code).toBe(3);
  // A read token cannot start a scan.
  expect((await cli(["live", "guard-e2e.example.com", "--scan"], env)).code).toBe(2);

  const server = spawn(process.execPath, [guard, "mcp"], { cwd: dir, env });
  const lines = createInterface({ input: server.stdout });
  const ask = async (id: number, method: string, params: object) => {
    const line = new Promise<string>((resolve) => lines.once("line", resolve));
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    return JSON.parse(await line);
  };
  await ask(1, "initialize", { protocolVersion: "2025-11-25" });
  const read = await ask(2, "tools/call", { name: "list_sites", arguments: {} });
  expect(read.result.content[0].text).toContain("guard-e2e.example.com");

  const tokens = await page.request.delete(`/api/growth/tokens/${made.data.id}`, {
    headers: { Origin: ORIGIN },
  });
  expect(tokens.ok()).toBe(true);
  const stopped = await ask(3, "tools/call", { name: "list_sites", arguments: {} });
  expect(stopped.result.isError).toBe(true);
  server.kill();
  expect((await cli(["sites"], env)).code).toBe(2);
});

test("local checks need no account", async () => {
  writeFileSync(join(dir, "old.txt"), "User-agent: *\nAllow: /\n");
  writeFileSync(join(dir, "new.txt"), "User-agent: *\nDisallow: /\n");
  const files = [join(dir, "old.txt"), join(dir, "new.txt")];
  expect((await cli(["robots", ...files])).code).toBe(0);
  expect((await cli(["robots", ...files, "--enforce"])).code).toBe(1);
});

test("the extension page fills in the site and removes it from the address", async ({ page }) => {
  const response = await page.goto(`/check/#site=${encodeURIComponent("https://example.com")}`);
  expect(response!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(page.getByLabel("Domain or URL to audit")).toHaveValue("https://example.com");
  expect(new URL(page.url()).hash).toBe("");
});
