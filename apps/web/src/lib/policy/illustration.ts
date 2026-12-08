/**
 * The Scenario Lab's labelled illustration — a synthetic robots.txt for a
 * made-up site, used so a visitor can see the lab work before pasting their
 * own file. Always presented as "Illustration — not a real site"; it is
 * never stored as, or mistaken for, an observation of a real website.
 */
export const ILLUSTRATION_LABEL = "Illustration — synthetic example, not a real site";

export const ILLUSTRATION_CURRENT = `# Illustration only — not a real site
User-agent: *
Disallow: /private/
Allow: /

User-agent: GPTBot
Disallow: /
`;

export const ILLUSTRATION_CANDIDATE = `# Illustration only — not a real site
User-agent: *
Content-signal: search=yes, ai-train=no
Disallow: /private/
Allow: /

User-agent: GPTBot
Disallow: /
`;

export const ILLUSTRATION_PATHS = ["/private/report.pdf", "/blog/"];
