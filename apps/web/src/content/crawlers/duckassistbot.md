---
name: "DuckAssistBot"
operator: "DuckDuckGo"
userAgentToken: "DuckAssistBot"
purpose: "search"
lifecycleStatus: "active"
officialSourceUrl: "https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot"
lastVerified: "2026-12-14"
summary: "Crawls pages in real time for DuckDuckGo's AI-assisted answers, which cite their sources; DuckDuckGo says the data is not used to train AI models."
metaDescription: "DuckAssistBot fetches pages for DuckDuckGo's AI-assisted answers, which cite sources. It honours robots.txt and its data is not used to train AI models."
faqs:
  - question: "Does blocking DuckAssistBot remove my site from DuckDuckGo search?"
    answer: "No. DuckDuckGo says opting out does not impact organic search rankings. Your site stays in its search results."
  - question: "Is DuckAssistBot used to train AI models?"
    answer: 'DuckDuckGo says: "This data is not used in any way to train AI models."'
---

DuckDuckGo documents `DuckAssistBot` as the crawler that "crawls pages in real-time for our
AI-assisted answers, which prominently cite their sources". CrawlPact classifies it as `search`:
it feeds an answer surface that cites sources, it honours `robots.txt`, and DuckDuckGo states it
is not used for training. Its documented user agent is
`DuckAssistBot/1.2; (+http://duckduckgo.com/duckassistbot.html)`.

## Site-owner controls

DuckDuckGo says a `robots.txt` rule for `DuckAssistBot` takes effect "after 72 hours and
DuckAssistBot will stop crawling your site". Opting out "does not impact organic search
rankings". DuckDuckGo publishes the bot's IP addresses at
`https://duckduckgo.com/duckassistbot.json` for verification.
