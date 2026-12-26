/**
 * Homepage FAQ (SRS §9.17). One list feeds both the visible accordion and the FAQPage JSON-LD in
 * `pages/index.astro`, so the structured data can never diverge from what visitors read (SRS §9.24).
 *
 * Covers all ten questions SRS §9.17 requires (installation, AI use, search-vs-training, supported
 * websites, purpose verification and crawler changes were added 2026-10-01; the earlier list
 * covered six) plus two that real reports prompt ("unspecified", llms.txt). Answers must stay
 * inside the approved claims in docs/brand/CLAIMS_AND_MESSAGING_GUIDE.md.
 */
export type FaqItem = { value: string; title: string; content: string };

export const HOMEPAGE_FAQ: FaqItem[] = [
  {
    value: "block-ai",
    title: "Does CrawlPact block AI crawlers?",
    content:
      "No. CrawlPact audits public policy signals and explains what they mean. Enforcement requires the website, CDN, WAF, hosting platform, or another control layer — CrawlPact never modifies your website.",
  },
  {
    value: "guarantee-obedience",
    title: "Does CrawlPact guarantee that crawlers obey robots.txt?",
    content:
      "No. robots.txt publishes instructions that compliant crawlers may follow. CrawlPact reports what your website declares; it cannot guarantee or observe what an external crawler actually does.",
  },
  {
    value: "install",
    title: "Do I need to install anything?",
    content:
      "No. A public audit only needs a domain name. CrawlPact retrieves publicly accessible resources such as robots.txt — it needs no code on your site, no DNS change and no server-log access.",
  },
  {
    value: "uses-ai",
    title: "Does CrawlPact use AI?",
    content:
      "No AI model is used to evaluate your policy. Findings come from deterministic parsers and rules applied to a versioned crawler registry, so the same public signals and registry release always produce the same result.",
  },
  {
    value: "search-vs-training",
    title: "Can I allow AI search but block AI training?",
    content:
      "Often, yes. Many operators use separate crawler tokens for search, training and user-triggered retrieval, so a policy can address each one. CrawlPact shows each purpose separately and flags rules that affect more than you intended.",
  },
  {
    value: "which-websites",
    title: "What websites can CrawlPact audit?",
    content:
      "Any publicly reachable website on any hosting provider or CDN. Private, internal and non-public addresses are refused, and results depend on the public resources being reachable at scan time.",
  },
  {
    value: "verification",
    title: "How are crawler purposes verified?",
    content:
      "Each crawler in the registry is sourced from its operator's own official documentation and carries a verification date. A purpose CrawlPact cannot confirm is recorded as unknown rather than guessed.",
  },
  {
    value: "crawler-changes",
    title: "What happens when a crawler changes?",
    content:
      "Registry changes are published as versioned releases. Saved domains can be re-evaluated against a new release, and reports distinguish registry-driven changes from changes to your own website.",
  },
  {
    value: "readiness-score",
    title: "What does the AI search readiness score show?",
    content:
      "It shows whether technical settings stop AI search crawlers from finding, reading or showing your pages. It does not show that a crawler visited, that a page is indexed, or that an AI answer will quote you. We show no score when we have too little evidence.",
  },
  {
    value: "unspecified",
    title: 'What does "no explicit rule" mean?',
    content:
      "It means CrawlPact did not detect an applicable rule for that crawler in the checked public signals. It is a neutral state — not automatically the same as permission or a block.",
  },
  {
    value: "llms-txt-required",
    title: "Is llms.txt required?",
    content:
      "No. llms.txt is an independent community proposal, not an IETF or W3C standard — no AI system is known to require or guarantee use of it. CrawlPact checks it when publicly available.",
  },
  {
    value: "legal-advice",
    title: "Does CrawlPact provide legal advice?",
    content:
      "No. CrawlPact is a technical auditing and monitoring tool, not a legal or compliance service, and a report is not a compliance certification.",
  },
  {
    value: "monitoring",
    title: "How do paid monitoring and notifications work?",
    content:
      "Paid plans schedule recurring scans (monthly or weekly, by plan) and surface changes through an in-app notification centre and a private Atom feed. The Agency plan can also send changes to Slack, Discord, Microsoft Teams or your own webhook. A scheduled report can go by email, but only to a person who confirmed the address.",
  },
];
