import { describe, expect, it } from "vitest";
import { parseRobotsTxt } from "@crawlpact/robots";
import { parseXml } from "./xml";
import { parseHtmlSignals } from "./html-signals";
import {
  MAX_RSL_SCAN_BYTES,
  discoverRsl,
  parseRslLinkHeader,
  rslValidationToDeclaration,
  validateRsl,
} from "./rsl";

// Templates from https://rslstandard.org/guide/getting-started (re-read 2026-10-15).
const NO_AI_TRAIN_OR_INPUT = `<rsl xmlns="https://rslstandard.org/rsl">
  <content url="/">
    <license>
      <prohibits type="usage">ai-train ai-input</prohibits>
    </license>
  </content>
</rsl>`;

const TRAINING_CUSTOM = `<rsl xmlns="https://rslstandard.org/rsl">
  <content url="/">
    <license>
      <permits type="usage">ai-train</permits>
      <payment type="subscription">
        <custom>https://example.com/contact-form.html</custom>
      </payment>
    </license>
  </content>
</rsl>`;

const COLLECTIVE = `<rsl xmlns="https://rslstandard.org/rsl">
  <content url="/" server="https://api.rslcollective.org">
    <license>
      <permits type="usage">ai-train</permits>
      <payment type="use">
        <standard>https://rslcollective.org/license</standard>
      </payment>
    </license>
  </content>
</rsl>`;

const CC_BY = `<rsl xmlns="https://rslstandard.org/rsl">
  <content url="/">
    <license>
      <permits type="usage">all</permits>
      <payment type="attribution">
        <standard>https://creativecommons.org/licenses/by/4.0/</standard>
      </payment>
    </license>
  </content>
</rsl>`;

describe("validateRsl — official templates", () => {
  it("accepts the 'AI training or search summaries prohibited' template", () => {
    const result = validateRsl(NO_AI_TRAIN_OR_INPUT);
    expect(result.conformant).toBe(true);
    expect(result.maxAgeDays).toBe(30);
    const license = result.contents[0]!.licenses[0]!;
    expect(license.usage).toEqual({
      search: "unspecified",
      "ai-index": "unspecified",
      "ai-input": "prohibited",
      "ai-train": "prohibited",
    });
    expect(license.payment).toEqual([
      { type: "free", standard: null, custom: null, amount: null, currency: null },
    ]);
  });

  it("reads an allow-list: only listed usages are permitted", () => {
    const license = validateRsl(TRAINING_CUSTOM).contents[0]!.licenses[0]!;
    expect(license.usage["ai-train"]).toBe("permitted");
    expect(license.usage.search).toBe("not_permitted");
    expect(license.payment[0]).toMatchObject({
      type: "subscription",
      custom: "https://example.com/contact-form.html",
    });
  });

  it("reports a licence server without contacting it", () => {
    const result = validateRsl(COLLECTIVE);
    expect(result.conformant).toBe(true);
    expect(result.contents[0]!.licenseServer).toBe("https://api.rslcollective.org");
    expect(result.diagnostics.find((d) => d.code === "LICENSE_SERVER")?.severity).toBe("info");
  });

  it("expands 'all' to every usage", () => {
    const license = validateRsl(CC_BY).contents[0]!.licenses[0]!;
    expect(Object.values(license.usage)).toEqual([
      "permitted",
      "permitted",
      "permitted",
      "permitted",
    ]);
  });

  it("flattens to the legacy declaration shape", () => {
    expect(rslValidationToDeclaration(validateRsl(NO_AI_TRAIN_OR_INPUT))).toMatchObject({
      discovered: true,
      prohibits: ["usage: ai-train ai-input"],
      paymentTerms: ["free"],
      issues: [],
    });
  });
});

describe("validateRsl — semantics", () => {
  it("gives prohibitions precedence over permissions, including via ai-all", () => {
    const xml = `<rsl xmlns="https://rslstandard.org/rsl"><content url="/"><license>
      <permits type="usage">search ai-train</permits><prohibits type="usage">ai-all</prohibits>
    </license></content></rsl>`;
    const result = validateRsl(xml);
    const license = result.contents[0]!.licenses[0]!;
    expect(license.usage.search).toBe("permitted");
    expect(license.usage["ai-train"]).toBe("prohibited");
    expect(license.usage["ai-index"]).toBe("prohibited");
  });

  it("notes a usage that is both permitted and prohibited", () => {
    const xml = `<rsl xmlns="https://rslstandard.org/rsl"><content url="/"><license>
      <permits type="usage">ai-train</permits><prohibits type="usage">ai-train</prohibits>
    </license></content></rsl>`;
    expect(validateRsl(xml).diagnostics.map((d) => d.code)).toContain("PROHIBITION_PRECEDENCE");
  });

  it("reads user and geo terms and rejects unknown vocabulary tokens", () => {
    const xml = `<rsl xmlns="https://rslstandard.org/rsl" max-age="7"><content url="/news/*"><license>
      <permits type="user">non-commercial education</permits>
      <permits type="geo">US EU</permits>
      <prohibits type="usage">ai-trainx</prohibits>
    </license></content></rsl>`;
    const result = validateRsl(xml);
    expect(result.maxAgeDays).toBe(7);
    const license = result.contents[0]!.licenses[0]!;
    expect(license.permits.user).toEqual(["non-commercial", "education"]);
    expect(license.permits.geo).toEqual(["US", "EU"]);
    expect(license.prohibits.usage).toEqual([]);
    expect(result.diagnostics.find((d) => d.code === "UNKNOWN_TOKEN")?.severity).toBe("warning");
  });

  it("validates payment amount currency and reporting", () => {
    const xml = `<rsl xmlns="https://rslstandard.org/rsl"><content url="/"><license>
      <payment type="crawl"><amount>0.01</amount></payment>
      <reporting type="telemetry" profile="https://example.com/profile" endpoint="http://insecure.example"/>
    </license></content></rsl>`;
    const codes = validateRsl(xml).diagnostics.map((d) => d.code);
    expect(codes).toContain("INVALID_CURRENCY");
    expect(codes).toContain("INVALID_REPORTING_ENDPOINT");
  });

  it("rejects at most one permits per type per licence", () => {
    const xml = `<rsl xmlns="https://rslstandard.org/rsl"><content url="/"><license>
      <permits type="usage">search</permits><permits type="usage">ai-train</permits>
    </license></content></rsl>`;
    expect(validateRsl(xml).diagnostics.map((d) => d.code)).toContain("DUPLICATE_TERM_TYPE");
  });

  it("requires the RSL 1.0 namespace and does not evaluate other namespaces as RSL 1.0", () => {
    const missing = validateRsl("<rsl><content url='/'><license/></content></rsl>");
    expect(missing.isRslDocument).toBe(true);
    expect(missing.conformant).toBe(false);
    expect(missing.diagnostics[0]!.code).toBe("WRONG_NAMESPACE");
    const other = validateRsl(
      '<rsl xmlns="https://rslstandard.org/rsl/0.9/"><content url="/"><license/></content></rsl>',
    );
    expect(other.diagnostics[0]!.message).toMatch(/earlier draft/);
  });

  it("treats unknown RSL-namespace elements as non-conformant and ignores foreign-namespace extensions", () => {
    const xml = `<rsl xmlns="https://rslstandard.org/rsl" xmlns:x="https://example.com/ext"><content url="/">
      <license><permits type="usage">search</permits><x:note>hi</x:note></license>
      <bogus/>
    </content></rsl>`;
    const result = validateRsl(xml);
    expect(result.conformant).toBe(false);
    expect(result.diagnostics.find((d) => d.code === "UNKNOWN_ELEMENT")?.message).toMatch(/bogus/);
    expect(result.diagnostics.find((d) => d.code === "EXTENSION_IGNORED")?.severity).toBe("info");
  });

  it("requires content url, licence and valid attributes", () => {
    const codes = validateRsl(
      '<rsl xmlns="https://rslstandard.org/rsl" max-age="0"><content encrypted="TRUE" server="http://x"></content></rsl>',
    ).diagnostics.map((d) => d.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "INVALID_MAX_AGE",
        "CONTENT_URL_MISSING",
        "INVALID_SERVER",
        "INVALID_ENCRYPTED",
        "NO_LICENSE",
      ]),
    );
  });

  it("allows an empty content url only for inline associations", () => {
    const xml =
      '<rsl xmlns="https://rslstandard.org/rsl"><content url=""><license/></content></rsl>';
    expect(validateRsl(xml).diagnostics.map((d) => d.code)).toContain("CONTENT_URL_EMPTY");
    expect(validateRsl(xml, { allowEmptyContentUrl: true }).conformant).toBe(true);
  });

  it("does not evaluate a document over the bounded size", () => {
    const result = validateRsl(NO_AI_TRAIN_OR_INPUT + " ".repeat(MAX_RSL_SCAN_BYTES));
    expect(result.truncated).toBe(true);
    expect(result.diagnostics[0]!.code).toBe("TRUNCATED");
  });

  it("reports a non-RSL root and malformed XML", () => {
    expect(validateRsl("<html><body/></html>").diagnostics[0]!.code).toBe("NOT_RSL");
    expect(
      validateRsl("<rsl xmlns='https://rslstandard.org/rsl'><content>").diagnostics[0]!.code,
    ).toBe("NOT_WELL_FORMED");
  });
});

describe("parseXml — safety", () => {
  it("rejects any DOCTYPE, so external entities can never be resolved (XXE)", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE rsl [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rsl>&xxe;</rsl>`;
    const result = parseXml(xxe);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/DOCTYPE/);
  });

  it("rejects entity-expansion payloads (billion laughs)", () => {
    const bomb = `<!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]><rsl>&lol2;</rsl>`;
    expect(parseXml(bomb).ok).toBe(false);
  });

  it("refuses undefined entities but decodes predefined and numeric references", () => {
    expect(parseXml("<a>&nbsp;</a>").ok).toBe(false);
    const ok = parseXml("<a>&lt;&amp;&#65;&#x42;</a>");
    expect(ok.ok && ok.root.children[0]).toEqual({ type: "text", value: "<&AB" });
  });

  it("bounds nesting depth", () => {
    const deep = "<a>".repeat(100) + "</a>".repeat(100);
    const result = parseXml(deep);
    expect(!result.ok && result.error).toMatch(/nesting/);
  });

  it("resolves namespaces and rejects undeclared prefixes", () => {
    const result = parseXml(
      '<r:rsl xmlns:r="https://rslstandard.org/rsl"><r:content url="/"/></r:rsl>',
    );
    expect(result.ok && result.root.namespace).toBe("https://rslstandard.org/rsl");
    expect(parseXml("<x:rsl/>").ok).toBe(false);
  });

  it("handles CDATA, comments and processing instructions", () => {
    const result = parseXml('<?xml version="1.0"?><!-- c --><a><![CDATA[<raw>]]><?pi x?></a>');
    expect(result.ok && result.root.children).toEqual([{ type: "text", value: "<raw>" }]);
  });

  it("rejects mismatched tags, duplicate attributes and trailing content", () => {
    expect(parseXml("<a></b>").ok).toBe(false);
    expect(parseXml('<a x="1" x="2"/>').ok).toBe(false);
    expect(parseXml("<a/><b/>").ok).toBe(false);
  });
});

describe("RSL discovery (RSL 1.0 §4)", () => {
  const base = {
    linkHeader: null,
    htmlLinks: [],
    inlineRsl: null,
    baseUrl: "https://example.com/",
  };

  it("selects a global robots.txt License line for crawlers in general", () => {
    const robots = parseRobotsTxt(
      "License: https://example.com/license.xml\nUser-agent: *\nAllow: /\n",
    );
    const result = discoverRsl({ ...base, robots });
    expect(result.selected).toMatchObject({
      method: "robots_license",
      url: "https://example.com/license.xml",
      lineNumber: 1,
    });
  });

  it("lets a License in the User-agent: * group override global lines", () => {
    const robots = parseRobotsTxt(
      "License: https://example.com/global.xml\nUser-agent: *\nLicense: https://example.com/star.xml\nAllow: /\n",
    );
    const result = discoverRsl({ ...base, robots });
    expect(result.selected?.url).toBe("https://example.com/star.xml");
    expect(result.issues.map((i) => i.code)).toContain("GLOBAL_OVERRIDDEN");
  });

  it("reports a named-crawler License without selecting it for crawlers in general", () => {
    const robots = parseRobotsTxt(
      "User-agent: ExampleBot\nLicense: https://example.com/bot.xml\nDisallow: /\n",
    );
    const result = discoverRsl({ ...base, robots });
    expect(result.candidates[0]).toMatchObject({
      appliesTo: "named_crawlers",
      userAgents: ["ExampleBot"],
    });
    expect(result.selected).toBeNull();
  });

  it("ignores a relative License URI with a warning", () => {
    const robots = parseRobotsTxt("License: /license.xml\n");
    const result = discoverRsl({ ...base, robots });
    expect(result.candidates).toEqual([]);
    expect(result.issues[0]!.code).toBe("LICENSE_NOT_ABSOLUTE");
  });

  it("falls back to the HTTP Link header, then HTML link, then inline script", () => {
    expect(
      discoverRsl({
        ...base,
        robots: null,
        linkHeader: '</l.xml>; rel="license"; type="application/rsl+xml"',
      }).selected,
    ).toMatchObject({ method: "http_link", url: "https://example.com/l.xml" });
    expect(
      discoverRsl({ ...base, robots: null, htmlLinks: ["https://example.com/h.xml"] }).selected
        ?.method,
    ).toBe("html_link");
    expect(discoverRsl({ ...base, robots: null, inlineRsl: "<rsl/>" }).selected?.method).toBe(
      "html_inline",
    );
    expect(discoverRsl({ ...base, robots: null }).selected).toBeNull();
  });

  it("parses only rel=license links with the RSL media type", () => {
    expect(
      parseRslLinkHeader(
        '<https://a.example/x.xml>; rel="license"; type="application/rsl+xml", <https://a.example/cc>; rel="license", <https://a.example/s>; rel="stylesheet"; type="application/rsl+xml"',
        "https://a.example/",
      ),
    ).toEqual(["https://a.example/x.xml"]);
  });

  it("extracts RSL links and inline RSL from homepage HTML", () => {
    const html = `<html><head><link rel="license" type="application/rsl+xml" href="https://example.com/l.xml">
      <link rel="license" href="https://creativecommons.org/licenses/by/4.0/">
      <script type="application/rsl+xml"><rsl xmlns="https://rslstandard.org/rsl"><content url=""><license/></content></rsl></script>
      </head></html>`;
    const signals = parseHtmlSignals(html);
    expect(signals.rslLinks).toEqual(["https://example.com/l.xml"]);
    expect(signals.policyReferenceLinks).toHaveLength(2);
    expect(signals.inlineRsl).toMatch(/^<rsl/);
  });
});
