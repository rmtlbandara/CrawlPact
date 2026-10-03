#!/usr/bin/env node
// Renders the CrawlPact Insights diagram cards (Insights Phase 1, 2026-09-30) from
// scripts/insight-image-sources/<slug>.html + _card.css into apps/web/public/og/insights/.
//
// Same approach as scripts/generate-og-images.mjs: Playwright (already a dev dependency) renders
// the source in a real browser at exact output dimensions — a deterministic, one-time asset build,
// not a runtime dependency, and no image-generation service or third-party CDN. WebP variants are
// encoded by Chromium itself (canvas.toDataURL), so no image library is added either. Re-run after
// editing a source; the outputs are committed like any other static asset.
//
// Per article (see docs/content/INSIGHTS_CONTENT_STANDARD.md, "Images"):
//   <slug>.png            1200x630   og:image / twitter:image
//   <slug>-16x9.webp      1200x675   lead figure, BlogPosting.image
//   <slug>-16x9-640.webp   640x360   hub/homepage thumbnail, small srcset candidate
//   <slug>-4x3.webp       1200x900   BlogPosting.image
//   <slug>-1x1.webp       1200x1200  BlogPosting.image
// `_hub.html` renders only apps/web/public/og/insights.png (the hub's social card).
//
// `--family=compare` (2026-10-03) renders the /compare/ cards from scripts/compare-image-sources/
// with the same _card.css and variants into apps/web/public/og/compare/crawlpact-vs-<slug>*.{png,webp}
// (descriptive filenames for image search), and `_hub.html` into apps/web/public/og/compare.png.
//
// Usage: node scripts/generate-insight-images.mjs [--family=insights|compare] [slug ...]

import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(scriptDir, "..", "apps/web/public");

const FAMILIES = {
  insights: {
    sourceDir: join(scriptDir, "insight-image-sources"),
    outDir: join(publicDir, "og/insights"),
    hubOut: join(publicDir, "og/insights.png"),
    fileStem: (slug) => slug,
    label: "CrawlPact Insights",
  },
  compare: {
    sourceDir: join(scriptDir, "compare-image-sources"),
    outDir: join(publicDir, "og/compare"),
    hubOut: join(publicDir, "og/compare.png"),
    fileStem: (slug) => `crawlpact-vs-${slug}`,
    label: "CrawlPact Compare",
  },
};
const args = process.argv.slice(2);
const familyName = (args.find((arg) => arg.startsWith("--family=")) ?? "--family=insights").slice(
  9,
);
const family = FAMILIES[familyName];
if (!family) throw new Error(`Unknown --family "${familyName}"`);
const { sourceDir, outDir } = family;

// One visual system for both families.
const familyCssPath = join(sourceDir, "_family.css");
const css = [
  readFileSync(join(scriptDir, "insight-image-sources", "_card.css"), "utf-8"),
  existsSync(familyCssPath) ? readFileSync(familyCssPath, "utf-8") : "",
].join("\n");
const icon = `data:image/webp;base64,${readFileSync(join(publicDir, "branding/crawlpact-icon.webp")).toString("base64")}`;

// `u` is the layout unit every size in _card.css scales from; `tall` stacks the diagram.
const VARIANTS = [
  { suffix: "", width: 1200, height: 630, format: "png", u: 20, tall: false },
  { suffix: "-16x9", width: 1200, height: 675, format: "webp", u: 20.5, tall: false },
  // Rendered at 1200x675 and downscaled, so the small thumbnail is the same composition.
  {
    suffix: "-16x9-640",
    width: 1200,
    height: 675,
    format: "webp",
    u: 20.5,
    tall: false,
    scaleTo: 640,
  },
  { suffix: "-4x3", width: 1200, height: 900, format: "webp", u: 22, tall: true },
  { suffix: "-1x1", width: 1200, height: 1200, format: "webp", u: 24, tall: true },
];

function documentFor(fragment, variant) {
  const meta = JSON.parse(/^<!--\s*(\{.*\})\s*-->/.exec(fragment)?.[1] ?? "{}");
  const bodyHtml = fragment.replace(/^<!--.*?-->\s*/, "");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
:root { --w: ${variant.width}px; --h: ${variant.height}px; --u: ${variant.u}px; }
${css}</style></head><body class="${[variant.tall ? "tall" : "", variant.format === "png" ? "flat" : ""].join(" ").trim()}">
<div class="top"><img src="${icon}" alt="" /><span>${family.label}</span><span class="pill">${meta.category ?? ""}</span></div>
${bodyHtml}
</body></html>`;
}

async function encodeWebp(page, png, targetWidth) {
  return page.evaluate(
    async ({ dataUrl, targetWidth }) => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      const width = targetWidth ?? img.naturalWidth;
      const height = Math.round((img.naturalHeight * width) / img.naturalWidth);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      context.imageSmoothingQuality = "high";
      context.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL("image/webp", 0.9);
    },
    { dataUrl: `data:image/png;base64,${png.toString("base64")}`, targetWidth },
  );
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const only = new Set(args.filter((arg) => !arg.startsWith("--")));
  const sources = readdirSync(sourceDir)
    .filter((file) => file.endsWith(".html") && !file.startsWith("_card"))
    .map((file) => basename(file, ".html"))
    .filter((slug) => only.size === 0 || only.has(slug));

  const browser = await chromium.launch();
  try {
    const encoder = await browser.newPage();
    for (const slug of sources) {
      const fragment = readFileSync(join(sourceDir, `${slug}.html`), "utf-8");
      const variants = slug === "_hub" ? VARIANTS.slice(0, 1) : VARIANTS;
      for (const variant of variants) {
        const page = await browser.newPage({
          viewport: { width: variant.width, height: variant.height },
        });
        await page.setContent(documentFor(fragment, variant), { waitUntil: "load" });
        const overflow = await page.evaluate(
          () =>
            document.body.scrollHeight > window.innerHeight + 1 ||
            document.body.scrollWidth > window.innerWidth + 1,
        );
        if (overflow) {
          const message = `${slug}${variant.suffix}: content overflows ${variant.width}x${variant.height}`;
          // INSIGHT_IMAGES_ALLOW_OVERFLOW=1 writes the clipped render anyway, for inspection only.
          if (process.env.INSIGHT_IMAGES_ALLOW_OVERFLOW !== "1") throw new Error(message);
          console.error(`WARNING: ${message}`);
        }
        const png = await page.screenshot({ type: "png" });
        await page.close();

        const outPath =
          slug === "_hub"
            ? family.hubOut
            : join(outDir, `${family.fileStem(slug)}${variant.suffix}.${variant.format}`);
        if (variant.format === "png") {
          writeFileSync(outPath, png);
        } else {
          const dataUrl = await encodeWebp(encoder, png, variant.scaleTo);
          if (!dataUrl.startsWith("data:image/webp"))
            throw new Error("Chromium did not encode WebP");
          writeFileSync(outPath, Buffer.from(dataUrl.split(",")[1], "base64"));
        }
        console.error(`Wrote ${outPath}`);
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
