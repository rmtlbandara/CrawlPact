---
title: "How agencies can sell AI search checks to clients"
description: "A simple service for agencies: the first check, the onboarding list, a pricing method with example numbers, and how to show proof without promising results."
category: "implementation"
publishedDate: "2026-12-26"
---

Sell the part you can prove: which AI and search crawlers can reach the client's pages, what blocks
them, and what changed. Do not sell a position in ChatGPT or Google. No public check can promise that.

## 1. Show one real problem first

Check the prospect's public website and look for one problem that the client can see for themselves. A
good first message has four parts:

1. The fact: "Your robots.txt blocks OAI-SearchBot on line 9."
2. The source: the address of the file, so they can open it.
3. The effect in the operator's own words: OpenAI says
   [sites that opt out are not shown in ChatGPT search answers](https://developers.openai.com/api/docs/bots).
4. The next step: one change, and who makes it.

If you find no problem, say so. Then offer to watch for changes. Contact only people you may contact
under the rules where you and they live.

The [example prospect report](/sample-prospect-report/) shows the page that a prospect opens. The
[sample report](/sample-report/) shows how a finding and its evidence look.

## 2. Ask these questions before you start

- Which websites and language versions are included?
- Do you want to appear in AI search? Do you want to allow AI training? These are two decisions.
- Which pages bring money or leads? Check those first.
- Who can change `robots.txt`, the CDN, the firewall and the page settings?
- Do you have a staging site, and how is it hidden from search?
- Who approves a change, and who do we call if a change goes wrong?
- Who may see the report?

Write down the answers. The first saved check is your "before". Later reports compare with it.

## 3. Agree what is included

A small service can be: one check with fixes, a second check after the fixes, and a monthly report.
Say clearly what is extra, for example development work, new content or more websites.

Also write what the service does not include. You cannot promise that a crawler visits, that a page is
indexed or that an answer quotes the client.

## 4. Set your price from your own time

There is no standard market price that we can point to with a good source. Work it out:

> monthly price = (hours per client × your hourly cost + tools per client) ÷ (1 − the margin you want)

**Example with invented numbers.** You spend 1.5 hours a month on a client. An hour costs you $60. The
tools cost $4 per client. You want a margin of 40%.

(1.5 × 60 + 4) ÷ 0.6 = $157 a month. Charge the first check and the fixes separately, because they
take more time than a normal month.

Track the real hours for the first three clients and correct the price.

## 5. Present proof, not a score

Clients remember the problem and the result, not the number. Use this order in each report:

1. What changed since the last report.
2. The most important problem, with the file and the line.
3. What we did, and the new check that shows it.
4. What we do not know yet.

When you connect a Search Console or analytics export, put it next to the finding. Do not write that
the finding caused the change in visits. Season, new content and reporting delays also move numbers.

## 6. Watch for the next change

Most of the later work comes from changes nobody planned: a new theme, a CDN setting, a staging rule
that went live. Check on a schedule, and put a
[check in the deployment](/guides/website-change-guard/) for clients whose developers use Git.

CrawlPact has tools for each step, such as private prospect results, branded reports and regular
reports. [For agencies](/for/agencies/) shows what they do, and [Pricing](/pricing/) shows the limits.
