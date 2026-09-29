import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLARITY_CONSENT_GRANTED, CLARITY_PROJECT_ID, CLARITY_TAG_URL } from "./clarity";
import { isGaEligibleRoute } from "./consent";
import { CSP_HEADER_VALUE } from "./security-headers";

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf-8");
}

/** Owner-supplied Microsoft snippet, byte-for-byte (2026-09-29 directive). */
const OWNER_SNIPPET = `(function(c,l,a,r,i,t,y){
c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
})(window, document, "clarity", "script", "yf18yfb8m9");`;

describe("MicrosoftClarity.astro — the canonical installation", () => {
  const component = read("../components/MicrosoftClarity.astro");

  it("carries the owner-supplied snippet verbatim", () => {
    const body = /<script type="text\/javascript">\n([\s\S]*?)\n<\/script>/.exec(component)?.[1];
    expect(body).toBe(OWNER_SNIPPET);
  });

  it("is the only project ID in use, and matches lib/clarity.ts", () => {
    expect(CLARITY_PROJECT_ID).toBe("yf18yfb8m9");
    expect(OWNER_SNIPPET).toContain(`"${CLARITY_PROJECT_ID}"`);
    expect(CLARITY_TAG_URL).toBe(`https://www.clarity.ms/tag/${CLARITY_PROJECT_ID}`);
  });

  it("sends the Consent V2 grant (analytics granted, ad storage denied) right after the snippet", () => {
    expect(component).toMatch(
      /<script is:inline define:vars=\{\{ consent: CLARITY_CONSENT_GRANTED \}\}>\s*window\.clarity\("consentv2", consent\);\s*<\/script>/,
    );
    expect(CLARITY_CONSENT_GRANTED).toEqual({ ad_Storage: "denied", analytics_Storage: "granted" });
  });

  it("never uses Clarity's user-identification or custom-tag APIs", () => {
    for (const source of [
      component,
      read("../components/AnalyticsConsent.tsx"),
      read("./analytics-loaders.ts"),
    ]) {
      expect(source).not.toMatch(/clarity\(\s*["'](identify|set)["']/);
    }
  });

  it("is stubbed by exactly one component and one client loader — no second installation anywhere", () => {
    const layout = read("../layouts/MarketingLayout.astro");
    expect(layout.match(/<MicrosoftClarity \/>/g)).toHaveLength(1);
    expect(read("../components/AnalyticsConsent.tsx")).not.toContain("clarity.ms");
    expect(read("./analytics-loaders.ts")).toContain("CLARITY_TAG_URL");
  });
});

describe("Clarity route scope (same allowlist as GA)", () => {
  it("MarketingLayout gates Clarity on production + granted consent + an eligible route", () => {
    const layout = read("../layouts/MarketingLayout.astro");
    expect(layout).toMatch(
      /const shouldRenderGa = isProduction && gaEligible && consentState === "granted";/,
    );
    expect(layout).toMatch(/const shouldRenderClarity = shouldRenderGa;/);
    expect(layout).toMatch(/\{shouldRenderClarity && <MicrosoftClarity \/>\}/);
  });

  it("is eligible on public marketing/content pages, including the /audit/ landing page", () => {
    for (const path of [
      "/",
      "/audit/",
      "/pricing/",
      "/guides/should-you-block-ccbot/",
      "/crawlers/gptbot/",
      "/tools/rsl-validator/",
    ]) {
      expect(isGaEligibleRoute(path), path).toBe(true);
    }
  });

  it("is never eligible on app, admin, auth, billing, private-report, audit-result, API or dev routes", () => {
    for (const path of [
      "/app",
      "/app/domains/",
      "/admin",
      "/admin/operations/",
      "/sign-in",
      "/pay",
      "/pay/",
      "/shared/abc123",
      "/audit/8b0e1c3a-5a55-4c1e-9f55-1a2b3c4d5e6f",
      "/audit/abc/",
      "/api/audit",
      "/dev/components",
      "/privacy/",
      "/404",
    ]) {
      expect(isGaEligibleRoute(path), path).toBe(false);
    }
  });
});

describe("CSP permits exactly the Clarity traffic Microsoft documents, nothing broader", () => {
  const directives = new Map(
    CSP_HEADER_VALUE.split("; ").map((directive) => {
      const [name, ...sources] = directive.split(" ");
      return [name!, sources];
    }),
  );
  const scriptSrc = directives.get("script-src")!;
  const connectSrc = directives.get("connect-src")!;

  it("allows the tag loader and the recorder script hosts only", () => {
    expect(scriptSrc).toContain("https://www.clarity.ms");
    expect(scriptSrc).toContain("https://scripts.clarity.ms");
    expect(scriptSrc.filter((source) => source.includes("clarity"))).toHaveLength(2);
    expect(scriptSrc).not.toContain("https://*.clarity.ms");
  });

  it("allows collection on Microsoft's load-balanced *.clarity.ms hosts and c.bing.com", () => {
    expect(connectSrc).toContain("https://*.clarity.ms");
    expect(connectSrc).toContain("https://c.bing.com");
  });

  it("never falls back to a bare scheme source for scripts or connections", () => {
    for (const sources of [scriptSrc, connectSrc]) {
      expect(sources).not.toContain("https:");
      expect(sources).not.toContain("*");
      expect(sources).not.toContain("http:");
    }
  });
});

describe("Clarity masking — data minimisation", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return sourceFiles(full);
      return /\.(astro|tsx?)$/.test(entry.name) && !entry.name.includes(".test.") ? [full] : [];
    });
  }
  const srcRoot = fileURLToPath(new URL("..", import.meta.url));

  it("nothing in the codebase ever unmasks content for Clarity", () => {
    const offenders = sourceFiles(srcRoot).filter((file) =>
      /data-clarity-unmask/.test(readFileSync(file, "utf-8")),
    );
    expect(offenders).toEqual([]);
  });

  it("masks the audit form, the only place a visitor's own domain appears on an eligible page", () => {
    expect(read("../components/AuditForm.tsx")).toMatch(/<form[\s\S]*?data-clarity-mask="true"/);
  });
});
