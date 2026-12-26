#!/usr/bin/env node
/**
 * Builds the two files people download from /downloads/: the change guard (command line and MCP
 * server in one file) and the Chrome extension. The output has no timestamps, so the same source
 * always gives the same bytes. `build-downloads.test.mjs` fails when a committed file is stale.
 *
 * A published version never changes. Raise the version for any change after release.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DOWNLOADS = join(root, "apps/web/public/downloads");
const { buildSync } = createRequire(join(root, "apps/web/package.json"))("esbuild");
const json = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));

function guard() {
  const { version } = json("packages/guard/package.json");
  const { outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ["packages/guard/src/bin.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    target: "node20",
    legalComments: "inline",
    banner: {
      js: `#!/usr/bin/env node\n// CrawlPact change guard ${version} - https://crawlpact.com`,
    },
  });
  return [`crawlpact-${version}.mjs`, Buffer.from(outputFiles[0].contents)];
}

/** A ZIP file with stored entries and a fixed date. */
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0); // version needed
    fields.writeUInt16LE(0x21, 8); // 1980-01-01
    fields.writeUInt32LE(crc32(data), 10);
    fields.writeUInt32LE(data.length, 14);
    fields.writeUInt32LE(data.length, 18);
    fields.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), fields, Buffer.from(name), data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    centrals.push(
      Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), fields, tail, Buffer.from(name)]),
    );
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...locals, directory, Buffer.from("PK\x05\x06"), end]);
}

function extension() {
  const { version } = json("apps/extension/manifest.json");
  const dir = join(root, "apps/extension");
  const names = readdirSync(dir).filter((n) => /\.(json|js|png)$/.test(n));
  const entries = names.sort().map((n) => [n, readFileSync(join(dir, n))]);
  return [`crawlpact-chrome-${version}.zip`, zip(entries)];
}

export const build = () => new Map([guard(), extension()]);
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(DOWNLOADS, { recursive: true });
  for (const [name, data] of build()) {
    writeFileSync(join(DOWNLOADS, name), data);
    console.log(`${sha256(data)}  ${name}`);
  }
}
