#!/usr/bin/env node
/**
 * Refreshes the crawler IP ranges that the browser-side log analyzer uses to check identity.
 * Each list comes from the operator's own published file. Run it at least every 90 days, because
 * the analyzer reports older ranges as inconclusive.
 */
import { writeFileSync } from "node:fs";

const SOURCES = {
  GPTBot: "https://openai.com/gptbot.json",
  "OAI-SearchBot": "https://openai.com/searchbot.json",
  "ChatGPT-User": "https://openai.com/chatgpt-user.json",
  // Anthropic publishes one list for its three robots.
  ClaudeBot: "https://claude.com/crawling/bots.json",
  "Claude-SearchBot": "https://claude.com/crawling/bots.json",
  "Claude-User": "https://claude.com/crawling/bots.json",
  Googlebot: "https://developers.google.com/static/crawling/ipranges/common-crawlers.json",
  bingbot: "https://www.bing.com/toolbox/bingbot.json",
  PerplexityBot: "https://www.perplexity.com/perplexitybot.json",
  "Perplexity-User": "https://www.perplexity.com/perplexity-user.json",
  Applebot: "https://search.developer.apple.com/applebot.json",
  CCBot: "https://index.commoncrawl.org/ccbot.json",
  DuckDuckBot: "https://duckduckgo.com/duckduckbot.json",
  DuckAssistBot: "https://duckduckgo.com/duckassistbot.json",
};

const byToken = {};
const failed = [];
for (const [token, url] of Object.entries(SOURCES)) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { prefixes } = await res.json();
    const ranges = prefixes.map((p) => p.ipv4Prefix ?? p.ipv6Prefix).filter(Boolean);
    if (!ranges.length) throw new Error("no ranges");
    byToken[token] = [...new Set(ranges)].sort();
  } catch (error) {
    failed.push(`${token}: ${error.message}`);
  }
}
const sources = Object.fromEntries(Object.keys(byToken).map((t) => [t, SOURCES[t]]));
const out = { snapshotDate: new Date().toISOString().slice(0, 10), sources, byToken };
writeFileSync(
  new URL("../packages/readiness/src/ip-ranges.json", import.meta.url),
  `${JSON.stringify(out)}\n`,
);
console.log(
  Object.entries(byToken)
    .map(([t, r]) => `${t}: ${r.length}`)
    .join("\n"),
);
if (failed.length) console.log(`Not included:\n${failed.join("\n")}`);
