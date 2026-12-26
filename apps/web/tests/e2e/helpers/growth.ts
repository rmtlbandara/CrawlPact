import { expect, type Page } from "@playwright/test";
import { addVirtualAuthenticator } from "./webauthn";
import { registerNewAccount, signInWithPasskey } from "./auth";
import { grantSuperAdminToCurrentUser, setPlan } from "./admin-db";

export const ORIGIN = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:4321";
// The CrawlPact-controlled fixture site that the other real-scan tests use.
const SITE = "e2e-fixture.crawlpact.com";

export async function send<T>(page: Page, method: string, path: string, data?: unknown) {
  const response = await page.request.fetch(path, { method, headers: { Origin: ORIGIN }, data });
  const text = await response.text();
  expect(response.ok(), `${path}: ${response.status()} ${text}`).toBe(true);
  return (JSON.parse(text) as { data: T }).data;
}

/** An admin session starts only at sign-in, so the person signs out and in again. */
export async function becomeAdmin(page: Page) {
  await grantSuperAdminToCurrentUser(page);
  await send(page, "POST", "/api/auth/logout");
  await signInWithPasskey(page);
}

/** An Agency account with one scanned site, AI search activity, a prospect, a comparison, a report,
 * a hosted page and a widget. */
export async function seedGrowthAccount(page: Page) {
  await addVirtualAuthenticator(page);
  await registerNewAccount(page, `Growth ${Date.now()}`);
  await setPlan(page, "agency");
  await send(page, "POST", "/api/domains", { target: SITE });
  await page.goto("/app/domains/");
  const href = await page
    .locator('a[href^="/app/domains/"][href*="-"]')
    .first()
    .getAttribute("href");
  const domainId = href!.split("/")[3]!;
  await send(page, "POST", `/api/domains/${domainId}/scan`, {});
  await send(page, "POST", "/api/growth/imports", {
    domainId,
    source: "gsc_ai",
    text: `Page,Clicks,Impressions\nhttps://${SITE}/,3,120\nhttps://${SITE}/pricing,1,40\n`,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-28",
  });
  const key = () => crypto.randomUUID();
  const comparison = await send<{ id: string }>(page, "POST", "/api/growth/comparisons", {
    domainId,
    peer: "example.com",
    idempotencyKey: key(),
  });
  const prospect = await send<{ id: string }>(page, "POST", "/api/growth/prospects", {
    target: SITE,
    label: "Fixture",
    idempotencyKey: key(),
  });
  const report = await send<{ id: string; link: string }>(page, "POST", "/api/growth/reports", {
    domainId,
    message: "Hello",
  });
  const details = {
    title: "Is your site ready for AI search?",
    providerName: "Example Agency",
    privacyUrl: "https://example.com/privacy",
    collectContact: true,
    allowedOrigins: ["https://agency.example"],
  };
  for (const kind of ["hosted", "widget"])
    await send(page, "POST", "/api/growth/pages", { kind, page: details });
  await page.goto("/app/prospects/pages/");
  const html = await page.content();
  const slug = (path: string) => new RegExp(`/${path}/([A-Za-z0-9_-]+)`).exec(html)![1]!;
  return {
    domainId,
    comparisonId: comparison.id,
    prospectId: prospect.id,
    reportId: report.id,
    reportPath: new URL(report.link).pathname,
    hostedPath: `/check/${slug("check")}`,
    widgetPath: `/embed/${slug("embed")}`,
  };
}
