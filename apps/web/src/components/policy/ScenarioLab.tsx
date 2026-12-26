import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Alert, Button, Input, Select, Textarea } from "@crawlpact/ui";
import { ScenarioResultView } from "./ScenarioResultView";
import type { PresentedScenario } from "./ScenarioResultView";

/**
 * Scenario Lab island (December 2026 amendment §5). Public mode posts to the
 * anonymous, rate-limited /api/scenario-lab/evaluate and stores nothing;
 * app mode posts to /api/app/scenarios with an Idempotency-Key (a retry of
 * the same request is never charged twice) and can save the result. In both
 * modes the evaluation is offline: the page never fetches the user's site.
 */

const PRESETS = [
  { value: "maximum_ai_visibility", label: "Maximum AI visibility" },
  { value: "allow_search_block_training", label: "Allow search, block training" },
  { value: "publisher_protection", label: "Publisher protection" },
  { value: "block_known_ai_crawlers", label: "Block known AI crawlers" },
];

type Source = "illustration" | "pasted" | "none" | "scan_snapshot";

export type ScenarioLabProps = {
  mode: "public" | "app";
  pathsLimit: number;
  illustration: { current: string; candidate: string; paths: string[]; label: string };
  /** App mode on a saved domain: start from the latest retained scan observation. */
  domain?: { id: string; name: string; scanId: string | null; preset: string } | null;
  /** Sign-in URL on the app host (public mode CTA). */
  signInUrl?: string;
  usage?: {
    used: number;
    limit: number;
    resetsAt: string;
    saved: number;
    savedLimit: number;
  } | null;
};

type ApiError = { code: string; message: string; details?: Record<string, unknown> };

function newKey() {
  return crypto.randomUUID().replace(/-/g, "");
}

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ScenarioLab({
  mode,
  pathsLimit,
  illustration,
  domain,
  signInUrl,
  usage: initialUsage,
}: ScenarioLabProps) {
  const ids = useId();
  const startFromScan = mode === "app" && domain?.scanId;
  const [preset, setPreset] = useState(domain?.preset ?? "allow_search_block_training");
  const [source, setSource] = useState<Source>(startFromScan ? "scan_snapshot" : "illustration");
  const [currentText, setCurrentText] = useState(illustration.current);
  const [candidateText, setCandidateText] = useState(illustration.candidate);
  const [header, setHeader] = useState("");
  const [pathsText, setPathsText] = useState(
    illustration.paths.slice(0, Math.max(0, pathsLimit - 1)).join("\n"),
  );
  const [saveName, setSaveName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [result, setResult] = useState<PresentedScenario | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [usage, setUsage] = useState(initialUsage ?? null);
  const [copied, setCopied] = useState(false);
  const lastRequest = useRef<{ payload: string; key: string } | null>(null);

  const paths = pathsText
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
  const pathsOver = paths.filter((p) => p !== "/").length + 1 > pathsLimit;

  function selectSource(next: Source) {
    setSource(next);
    if (next === "illustration") {
      setCurrentText(illustration.current);
      setCandidateText(illustration.candidate);
    } else if (next === "pasted" && currentText === illustration.current) {
      setCurrentText("");
    }
  }

  async function evaluate(event: FormEvent, save: boolean) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setSavedId(null);
    const body: Record<string, unknown> = {
      preset,
      currentSource: source,
      currentText: source === "pasted" ? currentText : null,
      candidateText,
      candidateHeader: header.trim() ? header.trim() : null,
      paths,
    };
    if (mode === "app") {
      body.domainId = domain?.id ?? null;
      body.scanId = source === "scan_snapshot" ? (domain?.scanId ?? null) : null;
      body.save = save
        ? { name: saveName.trim() || `Scenario ${new Date().toISOString().slice(0, 10)}` }
        : null;
    }
    const payload = JSON.stringify(body);
    // Same payload → same key, so a retry after a network error is never charged twice.
    const key = lastRequest.current?.payload === payload ? lastRequest.current.key : newKey();
    lastRequest.current = { payload, key };
    try {
      const response = await fetch(
        mode === "app" ? "/api/app/scenarios" : "/api/scenario-lab/evaluate",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(mode === "app" ? { "Idempotency-Key": key } : {}),
          },
          body: payload,
        },
      );
      const json = (await response.json().catch(() => null)) as {
        ok: boolean;
        data?: {
          result: PresentedScenario;
          saved: { id: string } | null | false;
          usage?: { evaluationsUsed: number; evaluationsLimit: number; resetsAt: string };
        };
        error?: ApiError;
      } | null;
      if (!json?.ok || !json.data) {
        setError(
          json?.error ?? {
            code: "INTERNAL_ERROR",
            message: "The scenario could not be evaluated. Try again.",
          },
        );
        return;
      }
      setResult(json.data.result);
      if (json.data.saved) setSavedId(json.data.saved.id);
      if (json.data.usage && usage) {
        setUsage({
          ...usage,
          used: json.data.usage.evaluationsUsed,
          saved: usage.saved + (json.data.saved ? 1 : 0),
        });
      }
    } catch {
      setError({
        code: "NETWORK",
        message:
          "Network error — your request was not lost. Try again; a retry is not charged twice.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function copyCandidate() {
    try {
      await navigator.clipboard.writeText(candidateText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const sourceOptions = [
    ...(mode === "app" && domain
      ? [{ value: "scan_snapshot", label: `Latest scan of ${domain.name}` }]
      : []),
    { value: "illustration", label: "Illustration (synthetic example)" },
    { value: "pasted", label: "Paste my current robots.txt" },
    { value: "none", label: "No current file" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => void evaluate(e, false)}
        aria-describedby={`${ids}-note`}
      >
        <p id={`${ids}-note`} className="text-supporting text-neutral-600">
          Offline simulation: CrawlPact evaluates the text you provide against its crawler registry.
          It does not fetch your site, change any file or contact any crawler.
          {mode === "public" && " Pasted text is not stored."}
        </p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${ids}-preset`}
              className="text-supporting font-medium text-neutral-800"
            >
              Policy preset
            </label>
            <div className="mt-1">
              <Select
                id={`${ids}-preset`}
                options={PRESETS}
                value={preset}
                onValueChange={setPreset}
              />
            </div>
          </div>
          <div>
            <label
              htmlFor={`${ids}-source`}
              className="text-supporting font-medium text-neutral-800"
            >
              Current policy
            </label>
            <div className="mt-1">
              <Select
                id={`${ids}-source`}
                options={sourceOptions}
                value={source}
                onValueChange={(v) => selectSource(v as Source)}
              />
            </div>
          </div>
        </div>

        {source === "illustration" && (
          <p className="rounded-control border border-warning/40 bg-warning-bg px-3 py-2 text-supporting text-neutral-800">
            {illustration.label}. Replace it with your own text to test your site.
          </p>
        )}
        {source === "scan_snapshot" && (
          <p className="text-supporting text-neutral-600">
            Uses the robots.txt retained from this domain's latest scan (labelled “Live observed”
            with its scan time). If that observation was an error or may be truncated, the current
            policy is treated as unknown.
          </p>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          {(source === "pasted" || source === "illustration") && (
            <div>
              <label
                htmlFor={`${ids}-current`}
                className="text-supporting font-medium text-neutral-800"
              >
                Current robots.txt
              </label>
              <Textarea
                id={`${ids}-current`}
                className="mt-1 min-h-56 font-mono text-code"
                value={currentText}
                readOnly={source === "illustration"}
                onChange={(e) => setCurrentText(e.target.value)}
                spellCheck={false}
              />
            </div>
          )}
          <div className={source === "pasted" || source === "illustration" ? "" : "lg:col-span-2"}>
            <label
              htmlFor={`${ids}-candidate`}
              className="text-supporting font-medium text-neutral-800"
            >
              Candidate robots.txt (what you are considering)
            </label>
            <Textarea
              id={`${ids}-candidate`}
              className="mt-1 min-h-56 font-mono text-code"
              value={candidateText}
              onChange={(e) => {
                setCandidateText(e.target.value);
                if (source === "illustration") setSource("pasted");
              }}
              spellCheck={false}
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${ids}-paths`}
              className="text-supporting font-medium text-neutral-800"
            >
              Paths to check (one per line; “/” is always included and counts — up to {pathsLimit})
            </label>
            <Textarea
              id={`${ids}-paths`}
              className="mt-1 min-h-24 font-mono text-code"
              value={pathsText}
              onChange={(e) => setPathsText(e.target.value)}
              aria-invalid={pathsOver}
              aria-describedby={pathsOver ? `${ids}-paths-error` : undefined}
              spellCheck={false}
            />
            {pathsOver && (
              <p id={`${ids}-paths-error`} className="mt-1 text-supporting text-error">
                Your {mode === "public" ? "anonymous" : "plan"} limit is {pathsLimit} paths per
                scenario, including “/”.
              </p>
            )}
          </div>
          <div>
            <label
              htmlFor={`${ids}-header`}
              className="text-supporting font-medium text-neutral-800"
            >
              Optional Content-Signal response header
            </label>
            <Input
              id={`${ids}-header`}
              className="mt-1 font-mono"
              value={header}
              onChange={(e) => setHeader(e.target.value)}
              placeholder="search=yes, ai-train=no"
              spellCheck={false}
            />
            <p className="mt-1 text-supporting text-neutral-600">
              Shown for reference only: the header transport is not documented by the Content
              Signals specification, so it never changes the robots.txt result.
            </p>
          </div>
        </div>

        {mode === "app" && (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div>
              <label
                htmlFor={`${ids}-name`}
                className="text-supporting font-medium text-neutral-800"
              >
                Name (only needed to save)
              </label>
              <Input
                id={`${ids}-name`}
                className="mt-1"
                value={saveName}
                maxLength={120}
                onChange={(e) => setSaveName(e.target.value)}
              />
            </div>
            {usage && (
              <p className="text-supporting text-neutral-600">
                {usage.used.toLocaleString("en-US")} of {usage.limit.toLocaleString("en-US")}{" "}
                evaluations used this month (UTC) · {usage.saved} of {usage.savedLimit} saved
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            isLoading={busy}
            disabled={pathsOver || candidateText.trim().length === 0}
          >
            Run simulation
          </Button>
          {mode === "app" && (
            <Button
              type="button"
              variant="secondary"
              isLoading={busy}
              disabled={pathsOver || candidateText.trim().length === 0}
              onClick={(e) => void evaluate(e as unknown as FormEvent, true)}
            >
              Run and save
            </Button>
          )}
        </div>
      </form>

      <div aria-live="polite">
        {error && (
          <Alert
            tone={
              error.code === "RATE_LIMITED" || error.code === "SCENARIO_QUOTA_EXCEEDED"
                ? "warning"
                : "error"
            }
            title="Not evaluated"
          >
            {error.message}
            {error.code === "RATE_LIMITED" && signInUrl && (
              <>
                {" "}
                <a
                  className="font-medium text-brand-700 underline underline-offset-2"
                  href={signInUrl}
                >
                  Sign in or create a free account
                </a>
              </>
            )}
          </Alert>
        )}
        {savedId && (
          <Alert tone="success" title="Saved">
            Saved to your scenarios. Opening it later re-runs the same pinned registry and ruleset
            and is never charged.
          </Alert>
        )}
      </div>

      {result && (
        <section aria-label="Simulation result" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 rounded-card border border-neutral-200 bg-neutral-50 p-3">
            <p className="text-supporting text-neutral-700">
              Candidate file: copy or download it to review and deploy yourself. CrawlPact does not
              change your site.
            </p>
            <Button type="button" variant="secondary" onClick={() => void copyCandidate()}>
              {copied ? "Copied" : "Copy candidate"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => download("robots.candidate.txt", candidateText)}
            >
              Download .txt
            </Button>
          </div>
          <ScenarioResultView result={result} />
          {mode === "public" && signInUrl && (
            <p className="text-body text-neutral-700">
              Want to save this, generate a minimal Fix Pack for a saved domain, or record an
              approved baseline?{" "}
              <a
                className="font-medium text-brand-700 underline underline-offset-2"
                href={signInUrl}
              >
                Sign in
              </a>{" "}
              — every plan, including Free, includes monthly scenario evaluations.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
