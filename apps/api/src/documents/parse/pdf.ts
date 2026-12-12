import type { Block, ParsedDocument } from "./types.js";

// pdfjs ships ESM under legacy/ for Node; we need positions, not just text, to find tables.
type TextItem = { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean };

interface Word {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Line {
  y: number;
  words: Word[];
  cells: string[];
  fontSize: number;
}

export async function parsePdf(buffer: Buffer): Promise<ParsedDocument> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const blocks: Block[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const words = (content.items as TextItem[])
      .filter((it) => it.str && it.str.trim().length > 0)
      .map<Word>((it) => ({
        text: it.str,
        x: it.transform[4],
        y: it.transform[5],
        w: it.width,
        h: Math.abs(it.transform[3]) || it.height || 10,
      }));
    blocks.push(...pageToBlocks(words, p));
  }

  return { blocks: mergeParagraphs(blocks), pageCount: doc.numPages };
}

/** Group positioned words into lines, lines into either tables or prose. */
function pageToBlocks(words: Word[], page: number): Block[] {
  if (words.length === 0) return [];
  const lines = buildLines(words);
  const bodySize = median(lines.map((l) => l.fontSize));
  const out: Block[] = [];

  let i = 0;
  while (i < lines.length) {
    // A table is a run of >= 2 consecutive lines that each split into >= 2 cells
    // with a consistent column count (±1) — the layout signal a human uses too.
    const run = tableRunLength(lines, i);
    if (run >= 2) {
      const rows = lines.slice(i, i + run).map((l) => l.cells);
      out.push({ kind: "table", markdown: toMarkdownTable(rows), page, rows: rows.length });
      i += run;
      continue;
    }
    const line = lines[i];
    const text = line.words.map((w) => w.text).join(" ").replace(/\s+/g, " ").trim();
    const isHeading = line.fontSize > bodySize * 1.15 && text.length < 120;
    out.push({ kind: isHeading ? "heading" : "paragraph", text, page });
    i++;
  }
  return out;
}

function buildLines(words: Word[]): Line[] {
  const sorted = [...words].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const w of sorted) {
    const last = lines[lines.length - 1];
    const tol = Math.max(2, w.h * 0.5);
    if (last && Math.abs(last.y - w.y) <= tol) last.words.push(w);
    else lines.push({ y: w.y, words: [w], cells: [], fontSize: w.h });
  }
  for (const l of lines) {
    l.words.sort((a, b) => a.x - b.x);
    l.fontSize = median(l.words.map((w) => w.h));
    l.cells = splitCells(l.words);
  }
  return lines;
}

/** Words separated by a gap much wider than a space belong to different cells. */
function splitCells(words: Word[]): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (i > 0) {
      const prev = words[i - 1];
      const gap = w.x - (prev.x + prev.w);
      const spaceWidth = Math.max(2.5, prev.h * 0.3);
      if (gap > spaceWidth * 3.2) {
        cells.push(cur.trim());
        cur = "";
      } else if (gap > spaceWidth * 0.3) {
        cur += " ";
      }
    }
    cur += w.text;
  }
  if (cur.trim()) cells.push(cur.trim());
  return cells;
}

function tableRunLength(lines: Line[], start: number): number {
  const first = lines[start];
  if (first.cells.length < 2) return 0;
  let n = 1;
  for (let j = start + 1; j < lines.length; j++) {
    const c = lines[j].cells.length;
    if (c < 2 || Math.abs(c - first.cells.length) > 1) break;
    n++;
  }
  return n;
}

function toMarkdownTable(rows: string[][]): string {
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const [head, ...body] = rows.map(pad);
  return [
    `| ${head.map(esc).join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...body.map((r) => `| ${r.map(esc).join(" | ")} |`),
  ].join("\n");
}

/** PDF text comes one visual line at a time; rejoin lines into paragraphs. */
function mergeParagraphs(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (
      b.kind === "paragraph" &&
      prev?.kind === "paragraph" &&
      prev.page === b.page &&
      !/[.:;!?]$/.test(prev.text) &&
      !/^[-•*\d]+[.)]?\s/.test(b.text)
    ) {
      prev.text += " " + b.text;
    } else {
      out.push({ ...b });
    }
  }
  return out;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
