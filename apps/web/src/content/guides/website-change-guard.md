---
title: "Check website changes before they block search crawlers"
seoTitle: "robots.txt CI check for AI and search crawlers"
description: "Compare robots.txt, pages and sitemaps before you publish. Use the command line, GitHub, GitLab, Claude Code, Codex, Chrome or webhooks."
category: "implementation"
publishedDate: "2026-12-26"
---

A small edit to `robots.txt` or a forgotten staging setting can hide a website from search. The
CrawlPact change guard compares the old and the new version and tells you which crawlers lose access.
It never changes your website.

## Command line

You need Node.js 20 or later. The guard is one file with no other packages.

```sh
curl -fsSLO https://crawlpact.com/downloads/crawlpact-1.0.0.mjs
echo "83bbeae0e7d5fc991ba5e63a5ed176668db0fc48549cda1878a6a474eab343bf  crawlpact-1.0.0.mjs" | shasum -a 256 -c
node crawlpact-1.0.0.mjs robots old-robots.txt new-robots.txt --path / --path /pricing
```

These checks run on your computer. They need no account and send nothing:

- `robots <old> <new>` shows which AI and search crawlers gain or lose access, with the page.
- `page <old> <new>` finds a new `noindex`, a lost title, a changed canonical address or missing
  text. Save the page with `curl -si` to compare its status, redirect and `X-Robots-Tag` too.
- `sitemap <old> <new>` finds important pages that left your sitemap.

If you mean to block training crawlers, say so. The guard then reports the block as intended:

```sh
node crawlpact-1.0.0.mjs robots old-robots.txt new-robots.txt --intended training
```

### Exit codes

The guard only reports by default, so it never stops a build. Add `--enforce` when you are ready.

<div class="table-scroll" role="region" aria-label="Exit codes" tabindex="0">

| Code | Meaning                                                             | When                              |
| ---- | ------------------------------------------------------------------- | --------------------------------- |
| 0    | Pass, or a warning                                                  | Also every report without enforce |
| 1    | Critical: search crawlers can lose access                           | With `--enforce`                  |
| 2    | Wrong command, file, token or site                                  | Always                            |
| 3    | No evidence, for example the site or both saved pages gave an error | With `--enforce`                  |

</div>

Add `--allow-unavailable` to keep building when there is no evidence. Add `--json` for a result that
another program can read.

## GitHub and GitLab

This GitHub workflow checks each pull request. It needs no secret, so it is safe for pull requests
from forks. Change `public/robots.txt` to the place of your file.

```yaml
name: Crawler access
on: pull_request
permissions:
  contents: read
jobs:
  guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - name: Compare robots.txt
        env:
          BASE: ${{ github.event.pull_request.base.sha }}
        run: |
          curl -fsSLO https://crawlpact.com/downloads/crawlpact-1.0.0.mjs
          echo "83bbeae0e7d5fc991ba5e63a5ed176668db0fc48549cda1878a6a474eab343bf  crawlpact-1.0.0.mjs" | sha256sum -c
          git show "$BASE:public/robots.txt" > old-robots.txt || touch old-robots.txt
          node crawlpact-1.0.0.mjs robots old-robots.txt public/robots.txt
```

The same check in GitLab:

```yaml
crawler-access:
  image: node:22
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  variables:
    GIT_DEPTH: 0
  script:
    - curl -fsSLO https://crawlpact.com/downloads/crawlpact-1.0.0.mjs
    - echo "83bbeae0e7d5fc991ba5e63a5ed176668db0fc48549cda1878a6a474eab343bf  crawlpact-1.0.0.mjs" | sha256sum -c
    - git show "$CI_MERGE_REQUEST_DIFF_BASE_SHA:public/robots.txt" > old-robots.txt || touch old-robots.txt
    - node crawlpact-1.0.0.mjs robots old-robots.txt public/robots.txt
```

### Check the live website after a deployment

This step scans a saved site and compares it with the scan before. It needs the Pro or Agency plan,
and each scan uses one manual scan from your plan.

1. In CrawlPact, open **Settings**, then **Integrations**. Make a token that can scan.
2. Save it as the secret `CRAWLPACT_TOKEN` in your repository.
3. Run this step after your deployment, on your main branch only.

```yaml
- name: Check the live site
  env:
    CRAWLPACT_TOKEN: ${{ secrets.CRAWLPACT_TOKEN }}
  run: node crawlpact-1.0.0.mjs live example.com --scan
```

GitHub does not give secrets to pull requests from forks. Do not use `pull_request_target` for this.

## Claude Code, Codex and Cursor

The same file is a read-only [MCP](https://modelcontextprotocol.io/) server. An assistant can list
your sites, read saved results, compare two robots.txt files and look up a fix. It cannot start a
scan or change your website.

Make a read-only token under **Settings**, **Integrations**. Put it in your shell as
`CRAWLPACT_TOKEN`, so it does not end up in a settings file. Then add the server.

For Claude Code:

```sh
claude mcp add crawlpact -- node /full/path/crawlpact-1.0.0.mjs mcp
```

For Codex, add this to `~/.codex/config.toml`:

```toml
[mcp_servers.crawlpact]
command = "node"
args = ["/full/path/crawlpact-1.0.0.mjs", "mcp"]
env_vars = ["CRAWLPACT_TOKEN"]
```

For Cursor, add this to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "crawlpact": {
      "command": "node",
      "args": ["/full/path/crawlpact-1.0.0.mjs", "mcp"],
      "env": { "CRAWLPACT_TOKEN": "${env:CRAWLPACT_TOKEN}" }
    }
  }
}
```

Results can contain text from websites. The server tells the assistant to treat that text as data.
Still read each change before you accept it. To end access, press **Stop** next to the token.

## Chrome extension

The extension adds one button. It opens CrawlPact with the address of the site in your current tab,
and you start the check yourself. It sees a tab only when you press the button. It passes on the site
address, such as `https://example.com`, without the page, the search text or your history.

1. Download [crawlpact-chrome-1.0.0.zip](/downloads/crawlpact-chrome-1.0.0.zip) and unpack it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Press **Load unpacked** and choose the folder.

It is not in the Chrome Web Store. The SHA-256 checksum of the file is
`d9490a3d3c897fa4ce82efa31f3a51dfa026467c86bbfdc1a68e6f26b72be08c`.

## Webhooks

On the Agency plan, CrawlPact can send a message when a site changes, a new problem appears or a page
is at risk. Open **Settings**, then **Integrations**, and paste the address your service gives you.

- **Slack:** make an app with an [incoming webhook](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/). Choose the format Slack.
- **Discord:** open the channel settings, then Integrations, then Webhooks. Choose the format Discord.
- **Microsoft Teams:** use the workflow that posts to a channel when a webhook request arrives. Choose
  the format Teams.
- **Make:** add the module Webhooks, Custom webhook. Choose the format Generic.
- **Zapier:** start with Webhooks by Zapier, Catch Raw Hook, so you can check the signature. Choose the
  format Generic.
- **n8n:** add a Webhook node with the method POST. Choose the format Generic.

### Check that a message came from us

Each generic message has two headers. `CrawlPact-Event-Id` stays the same when we send a message
again, so skip an id you have already handled. `CrawlPact-Signature` proves who sent it:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody is the text of the request before you parse it.
export function isFromCrawlPact(rawBody, header, secret) {
  const [, time, signature] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
  if (!time || Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${time}.${rawBody}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
```

We try a failed message up to six times. An answer in the 200 range tells us that it arrived.

## What the guard cannot tell you

The guard reads rules and pages. It does not show that a crawler visited, indexed or quoted your
site, and some crawlers do not follow `robots.txt`. See the [limits](/limitations/) and
[how we score](/scoring/).
