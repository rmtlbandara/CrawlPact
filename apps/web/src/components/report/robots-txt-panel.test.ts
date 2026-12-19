import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RobotsTxtPanel } from "./DeclarationSignals";

function renderStatus(statusCode: number | null, found = false) {
  return renderToStaticMarkup(
    createElement(RobotsTxtPanel, {
      signal: {
        checked: true,
        found,
        statusCode,
        sizeBytes: 0,
        lineCount: found ? 2 : 0,
        groups: [],
        sitemaps: [],
        issues: [],
      },
    }),
  );
}

describe("robots.txt evidence in the audit report", () => {
  it("explains a missing file without declaring an explicit allow rule", () => {
    expect(renderStatus(404)).toContain("permits crawlers to access");
    expect(renderStatus(404)).toContain("No explicit robots.txt rule");
  });

  it.each([503, 522, null])("explains an unreachable file (%s) and recovery", (status) => {
    const html = renderStatus(status);
    expect(html).toContain("declared policy is unknown");
    expect(html).toContain("assume complete disallow");
    expect(html).toContain("cached copy");
    expect(html).not.toContain("permits crawlers to access");
    const recovered = renderStatus(200, true);
    expect(recovered).toContain("2 lines");
    expect(recovered).not.toContain("unreachable");
  });

  it("distinguishes throttling from a missing file and a server error", () => {
    expect(renderStatus(429)).toContain("rate-limited");
    expect(renderStatus(429)).not.toContain("permits crawlers to access");
    expect(renderStatus(429)).not.toContain("assume complete disallow");
  });
});
