---
title: "AI crawler policy on Cloudflare"
description: "How Cloudflare's Bot Preference Sync, AI crawler policies and AI Crawl Control change the robots.txt your visitors get, checked against Cloudflare's docs."
platformName: "Cloudflare"
platformCategory: "managed_cdn"
summary: "Cloudflare can add its own rules above your robots.txt. It does this when Bot Preference Sync is on and at least one of your Search, Agent or Training policies restricts crawlers."
officialSources:
  [
    {
      title: "robots.txt setting",
      url: "https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/",
    },
    {
      title: "AI Crawl Control overview",
      url: "https://developers.cloudflare.com/ai-crawl-control/",
    },
    {
      title: "Have it both ways: stay discoverable in search while disallowing AI training",
      url: "https://blog.cloudflare.com/accountable-mixed-use-ai-crawlers/",
    },
  ]
platformDocsVerifiedDate: "2026-12-26"
publishedDate: "2026-08-04"
updatedDate: "2026-12-26"
relatedGuideSlugs:
  [
    "how-to-block-only-ai-training-crawlers",
    "blocking-ai-training-while-staying-visible-in-ai-search",
    "website-missing-from-chatgpt-search",
  ]
relatedCrawlerSlugs: []
relatedPlatformSlugs: ["wordpress", "shopify", "astro", "vercel", "netlify"]
---

> **What changed.** On 15 September 2026 Cloudflare added a **Disallow AI Training** setting, and
> **Block** now also applies to crawlers with more than one purpose, such as Googlebot, Bingbot and
> Applebot, search included. Bot Preference Sync replaced the older managed `robots.txt` switch. See
> [Cloudflare's Disallow AI Training setting](/insights/cloudflare-disallow-ai-training-search-discovery/).

## What CrawlPact can verify

CrawlPact reads the public `robots.txt`, meta tags and response headers of your domain, with everything
Cloudflare adds in front of your server. If Cloudflare adds rules, you see the combined file.

## What CrawlPact cannot verify

CrawlPact cannot see your Cloudflare dashboard. It reads the published file, not the settings behind it.
It also cannot see whether Cloudflare blocks a crawler at the edge: a block can apply to a real crawler
and not to our scanner. [CrawlPact vs Cloudflare AI Crawl Control](/compare/cloudflare-ai-crawl-control/)
explains how the two fit together.

## Where crawler policy may originate on Cloudflare

- **Your server's own `robots.txt`.** Cloudflare serves it unchanged when every policy allows crawlers.
- **Bot Preference Sync.** Cloudflare adds its rules above your file when two things are true: **Enable
  Bot Preference Sync** is on, and at least one of the Search, Agent or Training policies is set to
  Block, to Block on pages with ads or, for Training, to Disallow. If you have no `robots.txt`,
  Cloudflare makes one.
- **AI Crawl Control.** Allow and block rules for single crawlers, on all plans. These act on requests.
  They are not only text in a file.
- **Response headers** from your server, a Worker or a Transform Rule.

## Public signals relevant to Cloudflare

`robots.txt`, meta robots tags and `X-Robots-Tag`. The added section also has a `Content-signal` line for
search and AI training. Cloudflare says that following `robots.txt` is voluntary and does not technically
prevent access.

A Free plan site with no `robots.txt` and without the managed rules shows Cloudflare's Content Signals
Policy text when a crawler asks for the file. That text explains the terms. It sets no preference.

## Common conflicts or failure modes

- **You read the file on your server, not the live file.** The live file can start with Cloudflare's
  section, between the lines `BEGIN Cloudflare Managed content` and `END Cloudflare Managed Content`.
- **Two groups for the same crawler.** Your own group for `GPTBot` can follow Cloudflare's group for
  `GPTBot`. Most parsers join them. Test the live file, not only your part.
- **Block hides you from search.** Since September 2026, Block also covers mixed-purpose crawlers. To
  refuse training and stay in search, use Disallow for Training. Cloudflare says mixed-use crawlers are
  not blocked at the edge by that setting.
- **`robots.txt` allows a crawler and AI Crawl Control blocks it.** The file looks right, but the
  crawler still gets an error. Check both places.

## How to inspect the current public response

```sh
curl -s https://example.com/robots.txt
```

Read the whole answer, not only your own rules.

## How to implement or update policy safely

1. Save the live file first.
2. In the dashboard, open **Security Settings** and filter by **Bot traffic**. Open **AI Crawler and
   Agent access policies**.
3. To refuse training, choose **Disallow** for **Training**. Leave **Search** as it is.
4. Turn on **Enable Bot Preference Sync** if you want Cloudflare to publish the rules. Save.
5. Read the live file again. Cloudflare says the change shows in a few seconds and needs no cache purge.

To undo it, set the policy back and save. With every policy set to allow, Cloudflare serves your own file
unchanged. Edit your own rules on your server as before.

## How to verify after deployment

Check the live `robots.txt` for a search crawler and a training crawler. Then open the security events or
AI Crawl Control and confirm that the search crawler does not get a block.

## Monitoring and change detection

A saved site is checked again on your plan's schedule. A changed Cloudflare setting shows as a change in
the published file, even when nobody touched your server.

## Platform-specific limitations

- CrawlPact cannot confirm what Cloudflare blocks at the edge.
- CrawlPact cannot read your dashboard. It cannot say which person or setting made a change.
- Cloudflare lists pay per crawl as a private beta. We have not tested it.

## Related tools and crawler pages

See the [crawler directory](/crawlers/) for crawler names, and
[Block only AI training crawlers](/guides/how-to-block-only-ai-training-crawlers/) for rules that work on
any platform.

## Frequently asked questions

**Does CrawlPact configure Cloudflare for me?** No. You change settings in your own dashboard. CrawlPact
reads the public result.

**Can CrawlPact tell me that Cloudflare added rules?** You see them in the published file that we show as
evidence, with the line numbers.
