/**
 * Minimal text PDF writer for reports: A4, Helvetica, headings, paragraphs and page numbers. No
 * dependency, no images, no links and nothing fetched. The HTML report is the accessible version.
 */

const W = 595;
const H = 842;
const MARGIN = 56;

// Helvetica advance widths for codes 32 to 126, in 1/1000 em (Adobe core font metrics).
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const SUBSTITUTES: Record<string, string> = {
  "–": "-",
  "—": "-",
  "−": "-",
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "…": "...",
  "×": "x",
  "÷": "/",
  "→": "->",
  " ": " ",
};

/** WinAnsi text. A character the font cannot draw becomes `?`, and the caller is told. */
function latin(text: string): { text: string; lossy: boolean } {
  let lossy = false;
  let out = "";
  for (const ch of text) {
    const sub = SUBSTITUTES[ch] ?? ch;
    const code = sub.codePointAt(0)!;
    if (sub.length > 1 || (code >= 32 && code <= 126) || (code >= 161 && code <= 255)) out += sub;
    else if (/\s/.test(ch)) out += " ";
    else {
      out += "?";
      lossy = true;
    }
  }
  return { text: out, lossy };
}

const width = (text: string, size: number) => {
  let total = 0;
  for (let i = 0; i < text.length; i += 1) total += WIDTHS[text.charCodeAt(i) - 32] ?? 556;
  return (total * size) / 1000;
};

function wrap(text: string, size: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (width(word, size) > max) {
      let cut = word.length;
      while (width(word.slice(0, cut), size) > max) cut -= 1;
      if (line) lines.push(line);
      line = "";
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const next = line ? `${line} ${word}` : word;
    if (width(next, size) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export type PdfBlock = { kind: "title" | "heading" | "text" | "bullet"; text: string };

const STYLE = {
  title: { size: 20, font: "F2", before: 0, indent: 0 },
  heading: { size: 13, font: "F2", before: 16, indent: 0 },
  text: { size: 10, font: "F1", before: 5, indent: 0 },
  bullet: { size: 10, font: "F1", before: 4, indent: 12 },
} as const;

const escape = (text: string) => text.replace(/[\\()]/g, "\\$&");

export function renderPdf(title: string, blocks: readonly PdfBlock[]): Uint8Array<ArrayBuffer> {
  const pages: string[][] = [[]];
  let y = H - MARGIN;
  let lossy = false;
  const put = (block: PdfBlock) => {
    const style = STYLE[block.kind];
    const leading = style.size * 1.35;
    const clean = latin(block.text);
    lossy ||= clean.lossy;
    // Helvetica-Bold runs wider than the regular metrics, so bold text wraps a little earlier.
    const max = (W - 2 * MARGIN - style.indent) * (style.font === "F2" ? 0.9 : 1);
    const lines = wrap(clean.text, style.size, max);
    y -= style.before;
    // Keep a heading with at least two lines of what follows it.
    if (block.kind === "heading" && y - leading - 40 < MARGIN) y = 0;
    lines.forEach((line, i) => {
      if (y - leading < MARGIN) {
        pages.push([]);
        y = H - MARGIN;
      }
      y -= leading;
      const x = MARGIN + style.indent;
      if (block.kind === "bullet" && i === 0)
        pages.at(-1)!.push(`BT /F1 10 Tf ${MARGIN} ${y.toFixed(1)} Td (-) Tj ET`);
      pages
        .at(-1)!
        .push(`BT /${style.font} ${style.size} Tf ${x} ${y.toFixed(1)} Td (${escape(line)}) Tj ET`);
    });
  };
  blocks.forEach(put);
  if (lossy)
    put({
      kind: "text",
      text: "Some characters cannot be shown in this PDF and appear as a question mark. The web report shows them in full.",
    });

  const objects: string[] = [];
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
  objects[1] =
    "<< /Type /Catalog /Pages 2 0 R /Lang (en) /ViewerPreferences << /DisplayDocTitle true >> >>";
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  const font = (name: string) =>
    `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  objects[3] = font("Helvetica");
  objects[4] = font("Helvetica-Bold");
  pages.forEach((lines, i) => {
    const footer = `BT /F1 8 Tf ${MARGIN} 30 Td (Page ${i + 1} of ${pages.length}) Tj ET`;
    const stream = [...lines, footer].join("\n");
    objects[5 + i * 2] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
    objects[6 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  const info = objects.length;
  objects[info] = `<< /Title (${escape(latin(title).text)}) /Producer (CrawlPact) >>`;

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i < objects.length; i += 1) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i += 1)
    out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is a single WinAnsi byte, so string offsets equal byte offsets.
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}
