/**
 * Demo shops. "Harbor & Pine" has two common mistakes: a rule meant for AI training also blocks AI
 * search crawlers, and the pricing page still carries a staging noindex. "Oak & Tide" has neither.
 */
const SHOPS = {
  "demo-shop.crawlpact.com": {
    name: "Harbor & Pine",
    robots: [
      "User-agent: *",
      "Disallow: /cart",
      "",
      "# Keep our photos out of AI training",
      "User-agent: GPTBot",
      "User-agent: ClaudeBot",
      "User-agent: OAI-SearchBot",
      "User-agent: PerplexityBot",
      "Disallow: /",
    ],
    noindex: ["/pricing"],
  },
  "demo-rival.crawlpact.com": {
    name: "Oak & Tide",
    robots: [
      "User-agent: *",
      "Disallow: /cart",
      "",
      "User-agent: GPTBot",
      "User-agent: ClaudeBot",
      "Disallow: /",
    ],
    noindex: [],
  },
};
const PAGES = {
  "/": ["Handmade oak furniture", "We build tables, chairs and shelves to order in our workshop."],
  "/pricing": ["Prices and delivery", "A dining table starts at $890. Delivery takes three weeks."],
  "/services": [
    "Repair and restoration",
    "We repair old tables and chairs and match the first finish.",
  ],
  "/tables": ["Dining tables", "Solid oak tables for four, six or eight people, made to measure."],
  "/care": ["How to care for oak", "Wipe spills at once and oil the wood twice a year."],
};
const BODY =
  "Each piece starts as a single board that dries for two years before we cut it. We use joints instead of screws, so a chair can be taken apart, repaired and used by the next owner. Ask for a sample of the finish before you order, and we will send one with your quote.";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const shop = SHOPS[url.hostname];
    if (!shop) return new Response("Not found", { status: 404 });
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
    const send = (body, type, status = 200, extra = {}) =>
      new Response(body, {
        status,
        headers: {
          "content-type": `${type}; charset=utf-8`,
          "cache-control": "no-store",
          ...extra,
        },
      });
    if (url.pathname === "/robots.txt")
      return send(
        [...shop.robots, "", `Sitemap: ${url.origin}/sitemap.xml`, ""].join("\n"),
        "text/plain",
      );
    if (url.pathname === "/sitemap.xml")
      return send(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(
          PAGES,
        )
          .map((p) => `<url><loc>${url.origin}${p}</loc></url>`)
          .join("")}</urlset>`,
        "application/xml",
      );
    const page = PAGES[url.pathname];
    if (!page) return send("<title>Not found</title><h1>Not found</h1>", "text/html", 404);
    const name = shop.name.replace("&", "&amp;");
    const links = Object.entries(PAGES)
      .map(([p, [title]]) => `<li><a href="${p}">${title}</a></li>`)
      .join("");
    const noindex = shop.noindex.includes(url.pathname)
      ? '<meta name="robots" content="noindex">'
      : "";
    return send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${page[0]} | ${name}</title><meta name="description" content="${page[1]}">${noindex}<link rel="canonical" href="${url.origin}${url.pathname}"><style>body{font:18px/1.6 system-ui;max-width:42rem;margin:3rem auto;padding:0 1rem;color:#2a2118}a{color:#7a4a17}</style></head><body><p>${name} is an invented shop. CrawlPact uses it for demonstrations.</p><h1>${page[0]}</h1><p>${page[1]}</p><p>${BODY}</p><nav><ul>${links}</ul></nav></body></html>`,
      "text/html",
    );
  },
};
