import { useEffect, useState } from "react";
import { Tabs } from "@crawlpact/ui";
import { ScenarioLab } from "./ScenarioLab";
import type { ScenarioLabProps } from "./ScenarioLab";
import { FixPackPanel } from "./FixPackPanel";
import type { SavedFixPack } from "./FixPackPanel";
import { BaselinePanel } from "./BaselinePanel";
import type { BaselineHistory, PendingApproval } from "./BaselinePanel";

/**
 * Domain policy workspace (app host): Scenario Lab, Fix Packs and the
 * Approved baseline for one saved domain. The active tab is kept in the URL
 * (?tab=) so notification links can deep-link to the baseline.
 */
export type PolicyWorkspaceProps = {
  domain: { id: string; name: string; scanId: string | null; preset: string };
  lab: Omit<ScenarioLabProps, "mode" | "domain">;
  fixPacks: SavedFixPack[];
  baseline: BaselineHistory;
  monitoringIncluded: boolean;
  fixPacksEnabled: boolean;
  baselinesEnabled: boolean;
};

const TABS = ["scenario", "fix-packs", "baseline"] as const;
type Tab = (typeof TABS)[number];

export function PolicyWorkspace(props: PolicyWorkspaceProps) {
  const [tab, setTab] = useState<Tab>("scenario");
  const [pending, setPending] = useState<PendingApproval>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && (TABS as readonly string[]).includes(t)) setTab(t as Tab);
  }, []);

  function changeTab(next: string) {
    setTab(next as Tab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  return (
    <Tabs
      value={tab}
      onValueChange={changeTab}
      tabs={[
        {
          value: "scenario",
          label: "Scenario Lab",
          content: <ScenarioLab mode="app" domain={props.domain} {...props.lab} />,
        },
        {
          value: "fix-packs",
          label: "Fix Packs",
          content: props.fixPacksEnabled ? (
            <FixPackPanel
              domainId={props.domain.id}
              initialPacks={props.fixPacks}
              hasScan={props.domain.scanId !== null}
              onApprove={(id) => {
                setPending({ kind: "fix_pack", id, label: "the selected Fix Pack's robots.txt" });
                changeTab("baseline");
              }}
            />
          ) : (
            <p className="text-body text-neutral-700">
              Fix Packs are temporarily switched off. Saved packs remain available.
            </p>
          ),
        },
        {
          value: "baseline",
          label: "Approved baseline",
          content: props.baselinesEnabled ? (
            <BaselinePanel
              domainId={props.domain.id}
              initial={props.baseline}
              pending={pending}
              latestScanId={props.domain.scanId}
              monitoringIncluded={props.monitoringIncluded}
              onCancelPending={() => setPending(null)}
            />
          ) : (
            <p className="text-body text-neutral-700">
              Baseline approval is temporarily switched off.
            </p>
          ),
        },
      ]}
    />
  );
}
