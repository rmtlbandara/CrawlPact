import { track } from "../../lib/analytics-client";

const GOALS = [
  [
    "search",
    "Be found in AI search",
    "Find what stops search crawlers.",
    "/app/domains/?goal=search",
  ],
  [
    "training",
    "Control AI training",
    "Check that your rules match your choice.",
    "/app/domains/?goal=training",
  ],
  ["pages", "Protect key pages", "Watch the pages that matter most.", "/app/domains/?goal=pages"],
  ["compare", "Compare with a competitor", "See the gaps side by side.", "/app/compare/"],
  ["client", "Check a client's site", "Make a report you can send.", "/app/prospects/"],
  ["leads", "Get new leads", "Put a free check on your site.", "/app/prospects/pages/"],
] as const;

/** Plain links, so the choice works before the script loads. The goal is counted, never stored. */
export function GoalPicker() {
  const picked = (goal: string) => () => track("goal_selected", { goal });
  return (
    <section
      aria-labelledby="goal-heading"
      className="mt-8 rounded-panel border border-neutral-200 bg-white p-6 sm:p-8"
    >
      <h2 id="goal-heading" className="text-h2 text-neutral-950">
        What do you want to do first?
      </h2>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {GOALS.map(([id, title, text, href]) => (
          <li key={id}>
            <a
              href={href}
              onClick={picked(id)}
              className="block h-full rounded-card border border-neutral-200 p-4 hover:border-brand-600 hover:bg-brand-50"
            >
              <span className="block text-card-heading text-brand-700">{title}</span>
              <span className="mt-1 block text-supporting text-neutral-600">{text}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-body">
        <a
          href="/app/domains/"
          onClick={picked("skip")}
          className="font-medium text-brand-700 underline underline-offset-2"
        >
          Skip and add a site
        </a>
      </p>
    </section>
  );
}
