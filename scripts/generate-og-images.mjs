#!/usr/bin/env node
// Renders CrawlPact's social/SEO images from scripts/og-image-sources/<name>.html + _og.css into
// apps/web/public/og/ (Phase 1 UI overhaul, 2026-10-01 — replaces the earlier SVG-only cards).
//
// Social platforms (Facebook, X, LinkedIn, Slack, Discord, WhatsApp, iMessage) do not reliably
// render SVG for og:image/twitter:image, so every card is rasterised. Rather than an
// image-generation service, this uses Playwright (already a dev dependency for e2e/a11y) to render
// each editable HTML source in a real browser at exact output dimensions and screenshot it — a
// deterministic, one-time asset build, not a runtime dependency. WebP variants are encoded by
// Chromium itself (canvas.toDataURL), so no image library is added. Re-run after editing a source;
// outputs are committed like any other static asset.
//
// Each source starts with a JSON comment declaring its section label and variants:
//   og         <name>.png            1200x630   og:image / twitter:image
//   16x9       <name>-16x9.webp      1200x675   visible lead figure, Article image
//   16x9-640   <name>-16x9-640.webp   640x360   small responsive candidate / thumbnail
//   4x3        <name>-4x3.webp       1200x900   Article image
//   1x1        <name>-1x1.webp       1200x1200  Article image
// A render that overflows its canvas fails the build (OG_IMAGES_ALLOW_OVERFLOW=1 to inspect).
//
// Usage: node scripts/generate-og-images.mjs [name ...]

import { chromium } from "@playwright/test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const sourceDir = join(scriptDir, "og-image-sources");
const publicDir = join(scriptDir, "..", "apps/web/public");
const outDir = join(publicDir, "og");

const css = readFileSync(join(sourceDir, "_og.css"), "utf-8");
const icon = `data:image/webp;base64,${readFileSync(join(publicDir, "branding/crawlpact-icon.webp")).toString("base64")}`;

// `u` is the layout unit every size in _og.css scales from; `tall` stacks the composition.
const VARIANTS = {
  og: { suffix: "", width: 1200, height: 630, format: "png", u: 20, tall: false },
  "16x9": { suffix: "-16x9", width: 1200, height: 675, format: "webp", u: 20.5, tall: false },
  "16x9-640": {
    suffix: "-16x9-640",
    width: 1200,
    height: 675,
    format: "webp",
    u: 20.5,
    tall: false,
    scaleTo: 640,
  },
  "4x3": { suffix: "-4x3", width: 1200, height: 900, format: "webp", u: 18.5, tall: true },
  "1x1": { suffix: "-1x1", width: 1200, height: 1200, format: "webp", u: 21.5, tall: true },
};

function documentFor(fragment, variant) {
  const meta = JSON.parse(/^<!--\s*(\{.*\})\s*-->/.exec(fragment)?.[1] ?? "{}");
  const bodyHtml = fragment.replace(/^<!--.*?-->\s*/, "");
  return {
    meta,
    html: `<!doctype html><html><head><meta charset="utf-8"><style>
:root { --w: ${variant.width}px; --h: ${variant.height}px; --u: ${variant.u}px; }
${css}</style></head><body class="${variant.tall ? "tall" : ""}">
<div class="top"><img src="${icon}" alt="" /><span class="brand">CrawlPact</span><span class="section">${meta.section ?? ""}</span></div>
<div class="main">${bodyHtml}</div>
<div class="boundary"><span><b>Audits declared policy</b> — not crawler behaviour. Deterministic, vendor-neutral, evidence-based.</span><span class="url">crawlpact.com</span></div>
</body></html>`,
  };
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
      return canvas.toDataURL("image/webp", 0.88);
    },
    { dataUrl: `data:image/png;base64,${png.toString("base64")}`, targetWidth },
  );
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const only = new Set(process.argv.slice(2));
  const sources = readdirSync(sourceDir)
    .filter((file) => file.endsWith(".html") && !file.startsWith("_"))
    .map((file) => basename(file, ".html"))
    .filter((name) => only.size === 0 || only.has(name));

  const browser = await chromium.launch();
  try {
    const encoder = await browser.newPage();
    for (const name of sources) {
      const fragment = readFileSync(join(sourceDir, `${name}.html`), "utf-8");
      const declared = JSON.parse(/^<!--\s*(\{.*\})\s*-->/.exec(fragment)?.[1] ?? "{}");
      for (const key of declared.variants ?? ["og"]) {
        const variant = VARIANTS[key];
        if (!variant) throw new Error(`${name}: unknown variant "${key}"`);
        const page = await browser.newPage({
          viewport: { width: variant.width, height: variant.height },
        });
        await page.setContent(documentFor(fragment, variant).html, { waitUntil: "load" });
        const overflow = await page.evaluate(() => {
          const main = document.querySelector(".main");
          return (
            document.body.scrollHeight > window.innerHeight + 1 ||
            document.body.scrollWidth > window.innerWidth + 1 ||
            (main ? main.scrollHeight > main.clientHeight + 1 : false)
          );
        });
        if (overflow) {
          const message = `${name}${variant.suffix}: content overflows ${variant.width}x${variant.height}`;
          if (process.env.OG_IMAGES_ALLOW_OVERFLOW !== "1") throw new Error(message);
          console.error(`WARNING: ${message}`);
        }
        const png = await page.screenshot({ type: "png" });
        await page.close();
        const outPath = join(outDir, `${name}${variant.suffix}.${variant.format}`);
        if (variant.format === "png") {
          writeFileSync(outPath, png);
        } else {
          const dataUrl = await encodeWebp(encoder, png, variant.scaleTo);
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
