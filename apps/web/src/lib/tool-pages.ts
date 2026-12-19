/**
 * Content for the five free-tool pages (CP-02, 2026-10-15), rendered by
 * components/tools/ToolPage.astro. Every tool runs the same real audit and opens the report at its
 * own section (AuditForm `focus`) — there is no separate, simplified checker logic. Each statement
 * here describes behaviour that exists in packages/robots, packages/scanner or packages/policy;
 * when that behaviour changes, this file must change with it.
 */

export type ToolFocus = "crawlers" | "robots" | "llms" | "rsl" | "content-signals";

export type ToolPageContent = {
  slug: string;
  focus: ToolFocus;
  /** Rendered `<title>` (≤ 70 characters including the brand suffix). */
  documentTitle: string;
  description: string;
  h1: string;
  intro: string;
  checks: string[];
  example: {
    caption: string;
    input: string;
    inputLabel: string;
    results: Array<{ label: string; value: string; note?: string }>;
  };
  reading: Array<{ term: string; meaning: string }>;
  limits: string[];
  faqs: Array<{ question: string; answer: string }>;
  sources: Array<{ title: string; url: string }>;
  related: Array<{ title: string; href: string }>;
};

const RFC_9309 = {
  title: "RFC 9309 — Robots Exclusion Protocol",
  url: "https://www.rfc-editor.org/rfc/rfc9309",
};

export const TOOL_PAGES: Record<string, ToolPageContent> = {
  "ai-crawler-checker": {
    slug: "ai-crawler-checker",
    focus: "crawlers",
    documentTitle: "AI Crawler Checker: Which AI Bots Can Crawl a Site? | CrawlPact",
    description:
      "Check GPTBot, ClaudeBot, PerplexityBot and every documented AI crawler against your live robots.txt, by purpose, with the rule and line behind each result.",
    h1: "AI crawler checker",
    intro:
      "Enter a domain to see how its live robots.txt addresses every crawler in CrawlPact's source-verified registry — grouped by purpose, so a search crawler and a training crawler from the same company are never treated as one.",
    checks: [
      "Retrieves your robots.txt and evaluates each registry crawler's user-agent token against it, following RFC 9309 group selection.",
      "Groups results by purpose: search, training, user-triggered retrieval, agents, and other documented uses.",
      "Shows the matched rule and its line number for every allowed or blocked result.",
      'Checks the results against the objective you choose — for example, a training crawler left allowed under "allow search, block training".',
    ],
    example: {
      caption: "Synthetic example — not a real site",
      inputLabel: "robots.txt",
      input: "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /",
      results: [
        { label: "GPTBot (OpenAI, training)", value: "Blocked", note: "Disallow: / — line 2" },
        {
          label: "OAI-SearchBot (OpenAI, search)",
          value: "Allowed",
          note: "wildcard group, Allow: / — line 5",
        },
        {
          label: "ChatGPT-User (OpenAI, user-triggered)",
          value: "Allowed",
          note: "wildcard group, Allow: / — line 5",
        },
        {
          label: "ClaudeBot (Anthropic, training)",
          value: "Allowed",
          note: "wildcard group — no group names it",
        },
      ],
    },
    reading: [
      {
        term: "Allowed",
        meaning:
          "The most specific matching rule for the site root (/) allows it, or no rule matches.",
      },
      { term: "Blocked", meaning: "The most specific matching rule disallows the site root." },
      {
        term: "No explicit rule",
        meaning:
          "No group names the crawler and there is no wildcard (*) group. That is not the same as blocked.",
      },
      {
        term: "Resource unavailable",
        meaning:
          "robots.txt could not be retrieved, so nothing was evaluated. Crawlers treat a missing file differently from an error — see the troubleshooting guide.",
      },
    ],
    limits: [
      "Results are evaluated for the site root (/). A rule that only covers a sub-path (say, Disallow: /private/) does not change the root result.",
      "A robots.txt rule is a published instruction. CrawlPact cannot see whether a crawler visits or obeys it — that needs your server or CDN logs.",
      "Only crawlers in CrawlPact's registry are evaluated; each links to its operator's own documentation from the crawler directory.",
    ],
    faqs: [
      {
        question: "Does blocking GPTBot remove my site from ChatGPT search?",
        answer:
          "No. OpenAI documents separate tokens: GPTBot for training, OAI-SearchBot for search and ChatGPT-User for requests a user makes. The checker shows each one separately so you can see which you affect.",
      },
      {
        question: "Why does a crawler I never mentioned show as allowed?",
        answer:
          "Under RFC 9309 a crawler with no group of its own follows the wildcard (User-agent: *) group. If that group allows the root, so does the result.",
      },
      {
        question: "Is this the same as checking my server logs?",
        answer:
          "No. It reads what your robots.txt declares. Whether a crawler actually requested a page, or ignored the rule, only appears in server or CDN logs.",
      },
      {
        question: "Which AI crawlers are included?",
        answer:
          "Every evaluation-eligible crawler in the active registry release — the crawler directory lists them with their operator, purpose and last verification date.",
      },
    ],
    sources: [RFC_9309],
    related: [
      { title: "AI crawler directory", href: "/crawlers/" },
      {
        title: "GPTBot vs. OAI-SearchBot vs. ChatGPT-User",
        href: "/guides/gptbot-vs-oai-searchbot-vs-chatgpt-user/",
      },
      {
        title: "Block AI training without blocking AI search",
        href: "/guides/how-to-block-only-ai-training-crawlers/",
      },
      {
        title: "Why a robots.txt rule isn't blocking a crawler",
        href: "/guides/robots-txt-rule-not-blocking-a-crawler/",
      },
    ],
  },

  "robots-txt-ai-validator": {
    slug: "robots-txt-ai-validator",
    focus: "robots",
    documentTitle: "Robots.txt Validator for AI Crawlers (RFC 9309) | CrawlPact",
    description:
      "Validate your live robots.txt: groups, Allow and Disallow rules, sitemaps and syntax problems by line, then see how each AI crawler is affected under RFC 9309.",
    h1: "Robots.txt AI validator",
    intro:
      "Enter a domain to validate its live robots.txt the way RFC 9309 defines it — groups, rules, sitemap lines and syntax problems, each with its line number — and then see what those rules mean for documented AI crawlers.",
    checks: [
      "Parses every line: User-agent groups, Allow and Disallow rules, Sitemap lines, comments and fields outside RFC 9309.",
      "Reports syntax problems by line: a rule before any User-agent line, a line without a field name, an invalid Sitemap URL, an HTML page served instead of robots.txt, invalid encoding and oversized files.",
      "Notes a token that appears in more than one group (RFC 9309 combines them) and a wildcard group that blocks everything.",
      "Evaluates every registry AI crawler against the parsed rules and proposes copyable additions for the objective you choose.",
    ],
    example: {
      caption: "Synthetic example — not a real site",
      inputLabel: "robots.txt",
      input:
        "Disallow: /tmp/\nUser-agent: *\nAllow: /\nSitemap: /sitemap.xml\nContent-Signal: ai-train=no",
      results: [
        {
          label: "Line 1",
          value: "Warning",
          note: "A rule before any User-agent group is ignored",
        },
        { label: "Line 4", value: "Warning", note: "Sitemap must be an absolute URL" },
        {
          label: "Line 5",
          value: "Note",
          note: "Content-Signal is an extension, evaluated as Content Signals",
        },
        { label: "Groups", value: "1", note: "User-agent: * — lines 2–3" },
      ],
    },
    reading: [
      {
        term: "Error",
        meaning:
          "The file cannot be evaluated as robots.txt (for example, an HTML page was returned).",
      },
      {
        term: "Warning",
        meaning: "A line is ignored or likely to be read differently than intended.",
      },
      {
        term: "Note",
        meaning:
          "Context, not a defect — for example an extension field such as Content-Signal or License, which is evaluated in its own report section.",
      },
    ],
    limits: [
      "Matching follows RFC 9309 and common crawler behaviour; an individual crawler can interpret edge cases differently.",
      "Only the live robots.txt at the domain's root is read. Subdomains each have their own file.",
      "Valid syntax says nothing about whether crawlers comply.",
    ],
    faqs: [
      {
        question: "Does a valid robots.txt mean AI crawlers will follow it?",
        answer:
          "No. RFC 9309 defines the format; compliance is up to each crawler operator. The validator tells you what the file says and whether it is well-formed.",
      },
      {
        question: "Are Content-Signal and License lines errors?",
        answer:
          "No. They are extensions outside RFC 9309 and do not change Allow or Disallow evaluation. CrawlPact reads them separately as Content Signals and RSL declarations.",
      },
      {
        question: "What happens if my site has no robots.txt?",
        answer:
          "If robots.txt returns 404, RFC 9309 permits crawlers to access resources. A server or network failure leaves the declared policy unknown. CrawlPact shows the observed response and any rules it could read.",
      },
    ],
    sources: [RFC_9309],
    related: [
      { title: "robots.txt syntax basics", href: "/guides/robots-txt-syntax-basics/" },
      {
        title: "robots.txt vs. meta robots vs. X-Robots-Tag",
        href: "/guides/robots-txt-vs-meta-robots-vs-x-robots-tag/",
      },
      {
        title: "Why a robots.txt rule isn't blocking a crawler",
        href: "/guides/robots-txt-rule-not-blocking-a-crawler/",
      },
      { title: "AI crawler checker", href: "/tools/ai-crawler-checker/" },
    ],
  },

  "content-signals-checker": {
    slug: "content-signals-checker",
    focus: "content-signals",
    documentTitle: "Content Signals Checker for robots.txt (ai-train) | CrawlPact",
    description:
      "Read the Content-Signal lines in your robots.txt for each User-agent group (search, ai-input, ai-train) with line numbers, conflicts and what each value means.",
    h1: "Content Signals checker",
    intro:
      "Enter a domain to read the Content Signals its robots.txt declares — Cloudflare's search, ai-input and ai-train preferences — for each User-agent group, with the line each value comes from.",
    checks: [
      "Reads every Content-Signal line in the live robots.txt and assigns it to its User-agent group.",
      "Reports search, ai-input and ai-train as yes, no, unspecified, or ambiguous when one group declares both yes and no.",
      "Warns about a line outside any group, values other than yes or no, malformed pairs and repeated keys; notes unknown keys without interpreting them.",
      "Reports Cloudflare's testing-stage use extension (immediate, reference, full) without treating it as a core signal.",
      "Shows a homepage Content-Signal response header if one is sent, and compares the AI-training signal with any RSL licence.",
    ],
    example: {
      caption: "Cloudflare's managed robots.txt (documented example)",
      inputLabel: "robots.txt",
      input: "User-Agent: *\nContent-signal: search=yes, ai-train=no, use=reference\nAllow: /",
      results: [
        { label: "search", value: "yes", note: "line 2" },
        { label: "ai-input", value: "unspecified", note: "neither granted nor restricted" },
        { label: "ai-train", value: "no", note: "line 2" },
        { label: "use", value: "reference", note: "testing-stage extension, reported only" },
      ],
    },
    reading: [
      {
        term: "yes / no",
        meaning: "The publisher grants or restricts that use through Content Signals.",
      },
      {
        term: "Unspecified",
        meaning:
          "No value for that signal: the publisher neither grants nor restricts it here. It is not a block and not consent.",
      },
      {
        term: "Ambiguous",
        meaning: "The same group declares both yes and no; a reader cannot tell which applies.",
      },
    ],
    limits: [
      "Content Signals state preferences about use. They do not stop crawling, and not every crawler reads them.",
      "A robots.txt Allow is not consent to training, and a Disallow is not a licence term — CrawlPact never infers one from the other.",
      "Content Signals is a Cloudflare proposal (September 2025), not a ratified standard.",
    ],
    faqs: [
      {
        question: "Where should the Content-Signal line go?",
        answer:
          "Inside the robots.txt group it applies to — usually User-agent: *. A line before the first User-agent line applies to no group, and the checker warns about it.",
      },
      {
        question: "What does ai-input mean?",
        answer:
          "Using content as input to an AI answer — retrieval-augmented generation, grounding, or AI search summaries. ai-train covers training or fine-tuning models; search covers ordinary search results.",
      },
      {
        question: "Do I need Content Signals to appear in Google's AI features?",
        answer:
          "No. Google says no special files or markup are needed for AI Overviews or AI Mode; Google-Extended and snippet controls are its documented controls.",
      },
      {
        question: "Is a Content-Signal HTTP header enough?",
        answer:
          "Cloudflare documents Content Signals in robots.txt, not as a header. The checker still reports a header if you send one.",
      },
    ],
    sources: [
      {
        title: "Cloudflare — Content Signals Policy",
        url: "https://blog.cloudflare.com/content-signals-policy/",
      },
      {
        title: "Cloudflare — Managed robots.txt",
        url: "https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/",
      },
      {
        title: "Google — AI features and your website",
        url: "https://developers.google.com/search/docs/appearance/ai-features",
      },
    ],
    related: [
      {
        title: "How to set Content Signals in robots.txt",
        href: "/guides/how-to-set-the-content-signal-header/",
      },
      {
        title: "RSL vs. Content Signals vs. robots.txt",
        href: "/guides/rsl-vs-content-signals-vs-robots-txt/",
      },
      {
        title: "Content Signals use=reference explained",
        href: "/insights/cloudflare-content-signals-use-reference/",
      },
      {
        title: "Content Signals not detected? Troubleshooting",
        href: "/guides/rsl-or-content-signals-not-detected/",
      },
    ],
  },

  "rsl-validator": {
    slug: "rsl-validator",
    focus: "rsl",
    documentTitle: "RSL Validator: Check Your RSL 1.0 Licence File | CrawlPact",
    description:
      "Find the RSL licence your site declares through robots.txt, a Link header or HTML, and validate it against RSL 1.0: namespace, structure, usage and payment.",
    h1: "RSL validator",
    intro:
      "Enter a domain to find the RSL (Really Simple Licensing) licence it associates with its content and validate it against RSL 1.0 — then see, in plain terms, what it declares for search, AI indexing, AI input and AI training.",
    checks: [
      'Discovers the licence the way RSL 1.0 defines: a License line in robots.txt (the User-agent: * group overrides global lines), the homepage HTTP Link header, or a homepage <link rel="license" type="application/rsl+xml"> or inline script.',
      "Retrieves the licence that applies to crawlers in general through the same safe-fetch scanner, and lists every other association it found.",
      "Validates the RSL namespace, <rsl>/<content>/<license> structure, the usage, user and geo vocabularies, payment, reporting and legal terms, max-age and lastmod.",
      "Summarises each licence for search, ai-index, ai-input and ai-train as permitted, prohibited, not permitted (outside an allow-list) or unspecified — with prohibitions taking precedence, as RSL requires.",
      "Checks the legacy /.well-known/rsl.xml location only when nothing else is declared, and says so.",
    ],
    example: {
      caption: "Official RSL template (rslstandard.org)",
      inputLabel: "license.xml",
      input:
        '<rsl xmlns="https://rslstandard.org/rsl">\n  <content url="/">\n    <license>\n      <prohibits type="usage">ai-train ai-input</prohibits>\n    </license>\n  </content>\n</rsl>',
      results: [
        { label: "Conformance", value: "Conforms to RSL 1.0 Core" },
        { label: "search", value: "unspecified" },
        { label: "ai-input", value: "prohibited" },
        { label: "ai-train", value: "prohibited" },
        { label: "Payment", value: "free", note: "no <payment> element" },
      ],
    },
    reading: [
      {
        term: "Permitted",
        meaning: 'An allow-list (permits type="usage") includes it and no prohibition applies.',
      },
      { term: "Not permitted", meaning: "An allow-list exists and leaves it out." },
      { term: "Prohibited", meaning: "A prohibition names it directly, or through ai-all or all." },
      { term: "Unspecified", meaning: "The licence has no usage terms for it." },
    ],
    limits: [
      "RSL is a machine-readable declaration, not enforcement; no crawler is required to read it.",
      "CrawlPact never obtains licences, executes payments, contacts licence servers or decrypts content.",
      "One licence is evaluated per scan — the one that applies to crawlers in general; others are listed, not retrieved. The XML parser rejects DTDs and is bounded in size and depth.",
    ],
    faqs: [
      {
        question: "Where should I publish my RSL file?",
        answer:
          "Anywhere on your site at a stable URL, then associate it — most simply with a License: https://… line in robots.txt. RSL 1.0 does not define /.well-known/rsl.xml.",
      },
      {
        question: "Which RSL version does the validator use?",
        answer:
          "RSL 1.0 (published 10 December 2025) with its published errata. A document in another namespace, such as an earlier draft, is reported as not RSL 1.0 rather than guessed at.",
      },
      {
        question: 'Does permits type="usage" with search allow AI training?',
        answer:
          "No. permits is an allow-list: listing search alone means every other usage, including ai-train, is not permitted.",
      },
    ],
    sources: [
      { title: "RSL 1.0 specification", url: "https://rslstandard.org/rsl" },
      { title: "RSL 1.0 errata", url: "https://rslstandard.org/rsl/errata" },
      { title: "RSL getting started", url: "https://rslstandard.org/guide/getting-started" },
    ],
    related: [
      {
        title: "How to publish an RSL 1.0 licence",
        href: "/guides/how-to-publish-an-rsl-declaration/",
      },
      {
        title: "RSL vs. Content Signals vs. robots.txt",
        href: "/guides/rsl-vs-content-signals-vs-robots-txt/",
      },
      {
        title: "RSL not detected? Troubleshooting",
        href: "/guides/rsl-or-content-signals-not-detected/",
      },
      { title: "CrawlPact vs TollBit (licensing)", href: "/compare/tollbit/" },
    ],
  },

  "llms-txt-validator": {
    slug: "llms-txt-validator",
    focus: "llms",
    documentTitle: "llms.txt Validator: Check llms.txt and llms-full.txt | CrawlPact",
    description:
      "Check whether a site publishes llms.txt and llms-full.txt, their size, top-level heading and the links they list — and what an llms.txt file can and cannot do.",
    h1: "llms.txt validator",
    intro:
      "Enter a domain to check /llms.txt and /llms-full.txt: whether each exists, its size, whether it starts with a top-level Markdown heading, and the links it lists.",
    checks: [
      "Retrieves /llms.txt and /llms-full.txt through the safe-fetch scanner.",
      "Reports the HTTP outcome, file size and whether a top-level (# ) Markdown heading is present.",
      "Lists the linked resources the file points to (up to 50).",
      "Treats a missing file as informational, never as a fault.",
    ],
    example: {
      caption: "Synthetic example — not a real site",
      inputLabel: "llms.txt",
      input:
        "# Example Docs\n\n> Reference documentation for the Example API.\n\n## Guides\n- [Getting started](https://example.com/docs/start)\n- [Authentication](https://example.com/docs/auth)",
      results: [
        { label: "Top-level heading", value: "Present" },
        { label: "Linked resources", value: "2" },
        { label: "llms-full.txt", value: "Not found", note: "informational" },
      ],
    },
    reading: [
      { term: "Not found", meaning: "The file is optional. Its absence is not an error." },
      {
        term: "Missing heading",
        meaning: "The llmstxt.org proposal starts the file with an H1 naming the site.",
      },
    ],
    limits: [
      "llms.txt is a community proposal, not an IETF or W3C standard. No AI system is known to require it.",
      "Google says no special files are needed to appear in AI Overviews or AI Mode.",
      "Listed links are reported, not fetched — CrawlPact does not check that each one resolves.",
    ],
    faqs: [
      {
        question: "Will an llms.txt file improve my visibility in AI search?",
        answer:
          "There is no evidence it does for Google, which says no special files are needed for its AI features. Some tools and assistants may read it; CrawlPact does not claim any ranking effect.",
      },
      {
        question: "Does llms.txt control what AI crawlers may do?",
        answer:
          "No. It describes your site; it grants or restricts nothing. Crawling preferences live in robots.txt, and use preferences in Content Signals or RSL.",
      },
    ],
    sources: [
      { title: "llmstxt.org proposal", url: "https://llmstxt.org/" },
      {
        title: "Google — AI features and your website",
        url: "https://developers.google.com/search/docs/appearance/ai-features",
      },
    ],
    related: [
      {
        title: "How to publish an llms.txt file",
        href: "/guides/how-to-publish-an-llms-txt-file/",
      },
      { title: "Why an llms.txt file isn't validating", href: "/guides/llms-txt-not-validating/" },
      {
        title: "Google vs. Bing AI search visibility",
        href: "/insights/google-vs-bing-ai-search-visibility/",
      },
    ],
  },
};
