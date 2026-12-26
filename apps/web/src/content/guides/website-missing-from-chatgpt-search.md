---
title: "Why your website does not show in ChatGPT search"
description: "Check four things in order: the OAI-SearchBot rule, your firewall, noindex and the page itself. With a worked robots.txt example and what no tool can prove."
category: "troubleshooting"
publishedDate: "2026-12-26"
relatedCrawlerSlugs: ["oai-searchbot", "gptbot", "chatgpt-user"]
---

Start with `robots.txt`. OpenAI says sites that opt out of `OAI-SearchBot`
[are not shown in ChatGPT search answers](https://developers.openai.com/api/docs/bots), though they
can still appear as navigational links. If the crawler is allowed, check your firewall, then
`noindex`, then the page. Access makes a page possible to show. It does not promise that ChatGPT shows
it.

## 1. Is OAI-SearchBot allowed?

Open `https://your-site.com/robots.txt` and look for the group that names `OAI-SearchBot`. If no group
names it, the group for `*` applies.

This is a common mistake. The owner wanted to stop AI training and added every AI name they could find
to one group:

```text
# Keep our photos out of AI training
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: OAI-SearchBot
User-agent: PerplexityBot
Disallow: /
```

The last two names are for search. The corrected file keeps the training block:

```text
# Keep our photos out of AI training
User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /

User-agent: OAI-SearchBot
User-agent: PerplexityBot
Allow: /
```

OpenAI says each setting is independent, so you can allow search and still refuse training. It also
says a change can take about 24 hours to reach its systems. Test your new file in the
[robots.txt editor](/tools/robots-txt-editor/) before you publish it.

If your file also has rules for `*`, such as `Disallow: /cart`, copy them into the new group. A
crawler that finds its own name follows only that group.

## 2. Does your firewall let it in?

A correct `robots.txt` does not help if your host or CDN blocks the request. OpenAI recommends
allowing requests from the addresses it publishes in
[searchbot.json](https://openai.com/searchbot.json). Look in your firewall log for the user agent
`OAI-SearchBot` and the answers 403, 429 or 503. On Cloudflare, read
[AI crawler policy on Cloudflare](/platforms/cloudflare/) first.

Anyone can copy a user agent, so check the address too. CrawlPact accounts have a log
check that does this in your browser, without uploading the file. The [demo](/demo/) shows it.

## 3. Does the page ask not to be indexed?

Look for `noindex` in the page source and in the `X-Robots-Tag` response header. A header is easy to
miss because the page looks normal. Staging settings that reach the live site are a frequent cause.

## 4. Is the main text in the HTML?

View the page source, not the browser's inspector, and search for one sentence from the page. If it is
not there, JavaScript adds it later. We have not found a public OpenAI statement that promises to run
JavaScript, so put the main text in the HTML.

## What about ChatGPT-User?

It is not the search crawler. OpenAI says `ChatGPT-User` visits a page after a person asks, and is not
used to decide whether content may appear in search. See
[GPTBot vs. OAI-SearchBot vs. ChatGPT-User](/guides/gptbot-vs-oai-searchbot-vs-chatgpt-user/).

## What no checker can tell you

- Whether ChatGPT will show or quote a page. OpenAI does not publish a list of indexed pages.
- Whether a missing page is caused by access. A question may have better sources.
- Whether fixing access brings more visits. Compare your own analytics before and after.

The [AI search readiness checker](/tools/ai-search-readiness-checker/) runs the public checks on this
page for you. When a robots.txt rule blocks a crawler, it shows the file, the rule and the line.
