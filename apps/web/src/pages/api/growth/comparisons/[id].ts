import { ApiError } from "@crawlpact/core";
import { requirePlan, signedIn } from "../../../../lib/api-route";
import { toCsv } from "../../../../lib/csv";
import { deleteComparison, getComparison } from "../../../../lib/readiness/prospects";

export const prerender = false;

const missing = () => new ApiError("NOT_FOUND", "This comparison does not exist.");

/** GET: every check for both sites as CSV. */
export const GET = signedIn(async ({ db, user, plan, params }) => {
  requirePlan(plan.csvExportEnabled, "CSV export needs a higher plan. You can print the page.");
  const view = await getComparison(db, user.id, params.id!);
  if (!view) throw missing();
  const detail = (side: "target" | "peer", id: string) =>
    view[side].checks.find((c) => c.id === id)?.summary ?? "";
  return new Response(
    toCsv(
      ["Check", view.target.origin, view.peer.origin, "Detail for your site", "Detail for peer"],
      [
        ...view.comparison.rows.map((r) => [
          r.label,
          r.target,
          r.peer,
          detail("target", r.id),
          detail("peer", r.id),
        ]),
        ["Checked", view.createdAt, view.createdAt, "", ""],
        ["Scoring version", view.target.modelVersion, view.peer.modelVersion, "", ""],
      ],
    ),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="crawlpact-comparison.csv"',
        "Cache-Control": "private, no-store",
      },
    },
  );
});

export const DELETE = signedIn(async ({ db, user, params }) => {
  if (!(await deleteComparison(db, user.id, params.id!))) throw missing();
});
