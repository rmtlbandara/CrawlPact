import { signedIn } from "../../../../lib/api-route";
import { toCsv } from "../../../../lib/csv";
import { listLeads } from "../../../../lib/readiness/prospect-pages";

export const prerender = false;

export const GET = signedIn(async ({ db, user }) => {
  const leads = await listLeads(db, user.id);
  return new Response(
    toCsv(
      ["Received", "Website", "Name", "Email", "May contact", "May send news", "Agreed text"],
      leads.map((l) => [
        l.createdAt,
        l.origin,
        l.name ?? "",
        l.email,
        "yes",
        l.marketingConsent ? "yes" : "no",
        l.consentText,
      ]),
    ),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="crawlpact-leads.csv"',
        "Cache-Control": "private, no-store",
      },
    },
  );
});
