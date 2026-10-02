# Medium syndication package — Google Preferred Sources Insight

**Status: not published to Medium.** No authenticated Medium session, token or integration exists in
the release environment, so the agent could not import or publish the story. Medium's import tool
requires a signed-in account. Nothing in this file claims a Medium story exists.

CrawlPact is the canonical original. Syndicate only **after** the CrawlPact URL is live and
verified, and create **one** Medium copy only.

| Field                     | Value                                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical URL (import it) | `https://crawlpact.com/insights/google-preferred-sources-ai-mode-ai-overviews/`                                                                                                           |
| Title                     | Google Preferred Sources in AI Mode and AI Overviews: What Publishers Can Actually Influence                                                                                              |
| Subtitle                  | A Preferred Source can be highlighted for readers who choose it. That is personalisation — not a universal AI ranking boost or citation guarantee.                                        |
| Featured image            | `apps/web/public/og/insights/google-preferred-sources-ai-mode-ai-overviews.png` (1200×630; live at `https://crawlpact.com/og/insights/google-preferred-sources-ai-mode-ai-overviews.png`) |
| Image alt text            | Same as the article's `image.alt` frontmatter                                                                                                                                             |
| Topics (up to 5)          | Google Search, SEO, Search Engine Optimization, Publishing, Artificial Intelligence — use only those Medium offers                                                                        |
| Distribution              | Public; not metered (no owner policy requires the paywall)                                                                                                                                |

## Steps (Medium Help Center, "Importing a post to Medium")

Medium's help pages return HTTP 403 to automated fetches, so these steps come from the indexed
text of its help articles "Importing a post to Medium" and "Set a canonical link" (2026-10-02):

1. Signed in to Medium: **Stories → Import a story**, paste the canonical URL, **Import**. Medium
   states imported stories automatically get a canonical link to the original.
2. In the draft: check headings, links and both tables (the timeline and the publisher-lever
   table). If a table does not survive the import as a readable table, replace it with a short
   bulleted list carrying the same rows. Change wording only for formatting; any factual change must be made on CrawlPact first.
3. Set the featured image (upload the PNG above), add the alt text, set the subtitle and topics.
4. **More settings → Advanced settings**: confirm "This story was originally published elsewhere"
   shows the CrawlPact URL.
5. Publish, then **View page source** and confirm `<link rel="canonical"
href="https://crawlpact.com/insights/google-preferred-sources-ai-mode-ai-overviews/">` — never a
   medium.com canonical.

Do not add CrawlPact analytics or tracking pixels to the Medium story, and do not change
CrawlPact's canonical to point at Medium.
