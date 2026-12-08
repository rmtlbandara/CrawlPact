import { describe, expect, it } from "vitest";
import { POLICY_EXPORT_CSV_HEADERS, POLICY_EXPORT_SCHEMA, policyExportToCsv } from "./export";
import type { PolicyExport } from "./export";

function exportFixture(overrides: Partial<PolicyExport> = {}): PolicyExport {
  return {
    schema: POLICY_EXPORT_SCHEMA,
    generatedAt: "2026-12-08T00:00:00.000Z",
    account: { planId: "free" },
    notes: [],
    scenarios: [
      {
        name: '=HYPERLINK("https://evil.example","click")',
        domain: "example.com",
        preset: "allow_search_block_training",
        sourceKind: "pasted",
        labels: { current: "user_supplied", candidate: "simulated" },
        currentState: "retained",
        currentText: "User-agent: *\nDisallow: /secret-path/\n",
        currentHash: "aaa",
        candidateText: "User-agent: *\nAllow: /\n",
        candidateHash: "bbb",
        candidateHeader: null,
        paths: ["/", "/x"],
        registryVersion: "2026.09.1",
        rulesetVersion: "2026.12.1",
        inputHash: "ccc",
        summary: {},
        shares: { active: 1, revoked: 0, expired: 0 },
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    scenariosTruncated: false,
    baselines: [
      {
        domain: "example.com",
        version: 2,
        status: "active",
        preset: "publisher_protection",
        paths: ["/"],
        expectations: [],
        referenceKind: "observed_scan",
        referenceRobotsHash: "ddd",
        registryVersion: "2026.09.1",
        rulesetVersion: "2026.12.1",
        approvedAt: "2026-12-02T00:00:00.000Z",
        approvalReason: "+cmd|' /C calc'!A0",
        sourceStatus: "purged",
        supersededAt: null,
        createdAt: "2026-12-02T00:00:00.000Z",
        verifications: [
          {
            trigger: "manual",
            outcome: "website_regression",
            observedRobotsHash: "eee",
            registryVersion: "2026.09.1",
            rulesetVersion: "2026.12.1",
            details: {},
            createdAt: "2026-12-03T00:00:00.000Z",
          },
        ],
        verificationsTruncated: false,
      },
    ],
    baselinesTruncated: false,
    fixPacks: [],
    fixPacksTruncated: false,
    ...overrides,
  };
}

describe("policyExportToCsv", () => {
  it("writes one row per scenario and per baseline version under fixed headers", () => {
    // Plain-text cells only, so a comma split is a faithful parse (parseCsv is the
    // import reader and caps columns at 10).
    const fixture = exportFixture();
    fixture.scenarios[0]!.name = "Plain scenario";
    fixture.baselines[0]!.approvalReason = null;
    const lines = policyExportToCsv(fixture).trim().split("\r\n");
    const [header, ...rows] = lines.map((line) => line.split(","));
    expect(header).toEqual(POLICY_EXPORT_CSV_HEADERS);
    expect(rows.map((r) => r[0])).toEqual(["scenario", "baseline_version"]);
    expect(rows.every((r) => r.length === POLICY_EXPORT_CSV_HEADERS.length)).toBe(true);
    const baseline = rows[1]!;
    const col = (name: string) => baseline[POLICY_EXPORT_CSV_HEADERS.indexOf(name)];
    expect(col("source_status")).toBe("purged");
    expect(col("latest_outcome")).toBe("website_regression");
    expect(col("verifications_exported")).toBe("1");
  });

  it("neutralises spreadsheet formula injection in user-controlled cells", () => {
    const csv = policyExportToCsv(exportFixture());
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.example"",""click"")"`);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });

  it("never includes policy text in the CSV summary (the JSON export carries it)", () => {
    const csv = policyExportToCsv(exportFixture());
    expect(csv).not.toContain("secret-path");
    expect(csv).not.toContain("User-agent");
  });

  it("produces only a header row for an account with nothing saved", () => {
    const csv = policyExportToCsv(exportFixture({ scenarios: [], baselines: [] }));
    expect(csv.trim().split("\r\n")).toHaveLength(1);
  });
});
