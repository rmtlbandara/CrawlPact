---
title: "Cloudflare Content Signals use=reference: What immediate, reference and full Mean"
seoTitle: "Cloudflare Content Signals use=reference Explained"
description: "Cloudflare's Content Signals use field caps reuse at immediate, reference or full, separate from search, ai-input and ai-train. What it means, and its limits."
category: "publisher-policy"
publishedDate: "2026-10-02"
updatedDate: "2026-10-15"
sourceVerifiedDate: "2026-10-02"
image:
  alt: "Diagram: Content Signals has two separate dimensions. Purpose (search, ai-input, ai-train) runs across; the use ceiling (immediate, reference, full) runs up. use=reference is highlighted as retain, index and cite. Purpose and use are separate policy dimensions."
sources:
  - title: "Your site, your rules: new AI traffic options for all customers"
    publisher: "Cloudflare Blog"
    url: "https://blog.cloudflare.com/content-independence-day-ai-options/"
    sourceType: "official"
  - title: "robots.txt setting (Content use signal)"
    publisher: "Cloudflare Docs"
    url: "https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/"
    sourceType: "official"
  - title: "/crawl endpoint: Content Signals"
    publisher: "Cloudflare Browser Run Docs"
    url: "https://developers.cloudflare.com/browser-run/quick-actions/crawl-endpoint/"
    sourceType: "official"
  - title: "Crawl endpoint now respects the Content Signals use directive"
    publisher: "Cloudflare Changelog"
    url: "https://developers.cloudflare.com/changelog/post/2026-08-31-crawl-content-use/"
    sourceType: "official"
  - title: "Giving users choice with Cloudflare's new Content Signals Policy"
    publisher: "Cloudflare Blog"
    url: "https://blog.cloudflare.com/content-signals-policy/"
    sourceType: "official"
  - title: "Content Signals"
    publisher: "contentsignals.org"
    url: "https://contentsignals.org/"
    sourceType: "official"
  - title: "Have it both ways: stay discoverable in search while disallowing AI training"
    publisher: "Cloudflare Blog"
    url: "https://blog.cloudflare.com/accountable-mixed-use-ai-crawlers/"
    sourceType: "official"
cta: "audit"
relatedInsightSlugs:
  ["cloudflare-disallow-ai-training-search-discovery", "web-bot-auth-ai-agent-verification"]
relatedGuideSlugs: ["how-to-set-the-content-signal-header", "rsl-vs-content-signals-vs-robots-txt"]
relatedPlatformSlugs: ["cloudflare"]
---

Content Signals began with three _purpose_ signals in `robots.txt`: `search`, `ai-input` and
`ai-train`, each `yes` or `no`. On 1 July 2026 Cloudflare started testing a fourth, optional field,
`use`, which describes something different: **how much a crawler may keep and reuse** after it
has accessed your content. It takes one of three values — `immediate`, `reference` or `full` — and
Cloudflare now adds `use=reference` to the managed `robots.txt` it serves for customers who turned
that feature on.

> **Key takeaway.** Purpose and use are two separate dimensions. `ai-train=no` answers "for what
> purpose?"; `use=reference` answers "up to what level of reuse?". Neither replaces the other, and
> neither is a technical block.

## Where `use` stands today

Two facts set the frame. First, Cloudflare describes `use` as an extension it is **testing**: "we're
testing a new signal, use, that extends Content Signals". Second, as of 2 October 2026 the
Content Signals Policy site, contentsignals.org, still defines only the three purpose signals and
does not document `use`. Treat `use` as a Cloudflare-proposed extension that one major operator has
implemented, not as a settled part of the standard.

How to write the declaration itself, in `robots.txt` or elsewhere, is covered in [how to set
Content Signals](/guides/how-to-set-the-content-signal-header/). This article is about what the new
field means.

## Two dimensions, not one

<div class="table-scroll" role="region" aria-label="Content Signals purpose signals and the use ceiling compared" tabindex="0">

| Dimension             | Field      | Question it answers                               | Values                             |
| --------------------- | ---------- | ------------------------------------------------- | ---------------------------------- |
| Purpose               | `search`   | May content be used to build a search index?      | `yes` / `no`                       |
| Purpose               | `ai-input` | May content be input to AI models at query time?  | `yes` / `no`                       |
| Purpose               | `ai-train` | May content be used to train or fine-tune models? | `yes` / `no`                       |
| Use ceiling (testing) | `use`      | Up to what level may content be kept and reused?  | `immediate` / `reference` / `full` |

</div>

Cloudflare's managed line shows the two working together:

```txt
User-Agent: *
Content-signal: search=yes, ai-train=no, use=reference
Allow: /
```

Read literally, that says: search use is allowed, training is not, and whatever is allowed should
stay at or below reference-level reuse. `ai-input` is not set, which under Cloudflare's policy text
"neither grants nor restricts permission".

## The three levels — in two wordings

Cloudflare describes the levels in two places, and the wording is not identical:

<div class="table-scroll" role="region" aria-label="The three use levels as worded by Cloudflare's announcement and robots.txt docs versus its Browser Run docs" tabindex="0">

| Level       | Announcement and `robots.txt` docs      | Browser Run `/crawl` docs                                        |
| ----------- | --------------------------------------- | ---------------------------------------------------------------- |
| `immediate` | "interact, but store and reuse nothing" | "Ephemeral, single-response use, where content is not retained." |
| `reference` | "index, excerpt, and link back"         | "Content may be retained, indexed, or cited."                    |
| `full`      | "summarize and reproduce"               | "Unrestricted use, including AI training."                       |

</div>

The two agree on the order — `immediate` is the narrowest, `full` the broadest — and broadly on
`reference`: keep enough to index, quote briefly and link or cite. They differ on `full`: one
wording is about summarising and reproducing, the other explicitly includes AI training. That
difference is why the purpose signal still matters. A publisher that does not want training
should say `ai-train=no`, not rely on a use level to imply it.

`reference` is the middle ground many publishers want: discoverable, linkable and citable, without
granting summarisation, reproduction or unrestricted reuse. `immediate` goes further — interact,
keep nothing — and `full` is the least restrictive ceiling.

## One crawler that enforces it

Cloudflare's own Browser Run `/crawl` endpoint shows how a crawler can honour the field. Since 31
August 2026 a caller declares a `contentUse` of `reference` or `full` (default `full`), and the crawl
is rejected with a `400` error when that declared level "is more permissive than the site's
declared `use` level":

- the site sets `use=full`, or no `use` at all — any `contentUse` is allowed;
- the site sets `use=reference` — `contentUse: "reference"` is allowed, the default `full` is not;
- the site sets `use=immediate` — every crawl is rejected, because `/crawl` stores what it fetches,
  which Cloudflare says "is not compatible with ephemeral, single-response use".

The same endpoint enforces the purpose signals: by default it declares all three purposes, so a
site's `ai-train=no` rejects the crawl unless the caller narrows its declared purposes to, say,
`search`. And Cloudflare is explicit that this is a matter of trust: "Content Signals are
trust-based. By setting `crawlPurposes` and `contentUse`, you are declaring to the site owner how
you intend to use the crawled content."

Cloudflare has also said it is building Bot Management rules that select and block bots by
content use, is tracking content use for bots in its BotBase directory, and that "bots that
reproduce in full cannot have the Verified status". Those are Cloudflare's own programmes; they do
not make other crawlers honour the field.

## Declaration, compliance, enforcement and rights are four layers

<div class="table-scroll" role="region" aria-label="Four layers a use=reference declaration does and does not reach" tabindex="0">

| Layer       | Question                                     | What a `use=reference` line does                                                                                                                                                                   |
| ----------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Declaration | What does the site say it permits?           | States the ceiling publicly, in machine-readable form                                                                                                                                              |
| Compliance  | Does a given crawler read and honour it?     | Depends on the crawler; Cloudflare's `/crawl` documents that it does                                                                                                                               |
| Enforcement | Is a non-compliant request actually stopped? | Nothing by itself — Cloudflare says `robots.txt` compliance is voluntary                                                                                                                           |
| Rights      | What is the legal effect?                    | Cloudflare's policy text frames restrictions as express reservations of rights under Article 4 of EU Directive 2019/790; how that applies to a given case is a legal question, not a technical one |

</div>

Keeping these apart prevents both mistakes: treating the line as a lock, and treating it as
meaningless because it is not one.

## Managed `robots.txt` is changing

Cloudflare announced on 15 September 2026 that Managed robots.txt will be deprecated in favour of
Bot Preference Sync, which writes `robots.txt` groups from your Search, Training and Agent
settings. Cloudflare's published Bot Preference Sync example shows `User-agent` and `Disallow`
groups; its posts do not say whether the `use` field carries over. Check your live `robots.txt`
after any migration rather than assuming the `Content-signal` line is still there.

## What CrawlPact checks today

Since 15 October 2026 (ruleset 2026.10.1), CrawlPact's
[Content Signals checker](/tools/content-signals-checker/) reads `Content-Signal` lines inside
`robots.txt` — where Cloudflare and contentsignals.org document them — and reports `search`,
`ai-input` and `ai-train` for each User-agent group, with line numbers. It reports `use` as
Cloudflare's testing-stage extension without interpreting it, and still shows a homepage
`Content-Signal` response header if a site sends one. Before that date the checker read only the
response header. CrawlPact does not turn a trust-based signal into enforcement, decide its
legal effect, or confirm which crawlers honour it.

## The takeaway

`use=reference` is a ceiling on reuse, not a replacement for `search`, `ai-input` or `ai-train`. It
gives publishers a way to say "you may index, excerpt and cite this — not more" in the same line
that already states purposes. It is still a Cloudflare test, with one documented enforcing
crawler. Set purposes explicitly, add a use ceiling if it matches your intent, verify the live
`robots.txt`, and use enforcement controls when a preference is not enough — see [Cloudflare's
Disallow AI Training setting](/insights/cloudflare-disallow-ai-training-search-discovery/) for how
Cloudflare pairs preference with blocking.
