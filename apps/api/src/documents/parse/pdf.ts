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
interface Cell {
  text: string;
  x: number;
  /** right edge */
  x2: number;
}
interface Line {
  y: number;
  words: Word[];
  cells: Cell[];
  fontSize: number;
}

const BULLET = /^[•●○▪■◦\-–*]$/;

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
    // Bullet glyph in its own cell = list item, not a two-column table.
    if (lines[i].cells.length >= 2 && BULLET.test(lines[i].cells[0].text)) {
      out.push({ kind: "paragraph", text: "- " + lines[i].cells.slice(1).map((c) => c.text).join(" "), page });
      i++;
      continue;
    }
    const table = collectTable(lines, i);
    if (table) {
      // Wrapped header cells often arrive as a short jumbled paragraph just above the grid.
      // Keep it with the table so the model still sees the column names.
      const prev = out[out.length - 1];
      let caption = "";
      if (prev?.kind === "paragraph" && prev.text.length < 300 && looksLikeData(table.rows[0])) {
        caption = `Column headers (as printed): ${prev.text}\n\n`;
        out.pop();
      }
      out.push({ kind: "table", markdown: caption + toMarkdownTable(table.rows), page, rows: table.rows.length });
      i += table.consumed;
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
function splitCells(words: Word[]): Cell[] {
  const cells: Cell[] = [];
  let cur = "";
  let curX = words[0]?.x ?? 0;
  let curX2 = curX;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (i > 0) {
      const prev = words[i - 1];
      const gap = w.x - (prev.x + prev.w);
      const spaceWidth = Math.max(2.5, prev.h * 0.3);
      if (gap > spaceWidth * 2.4) {
        cells.push({ text: cur.trim(), x: curX, x2: curX2 });
        cur = "";
        curX = w.x;
      } else if (gap > spaceWidth * 0.3) {
        cur += " ";
      }
    }
    cur += w.text;
    curX2 = w.x + w.w;
  }
  if (cur.trim()) cells.push({ text: cur.trim(), x: curX, x2: curX2 });
  return cells;
}

/**
 * A table starts at a line with >= 2 cells; its cell x-positions define the columns.
 * Following lines belong to the table while every cell sits under a known column.
 * Lines are then grouped into rows by vertical gap, because a wrapped or vertically
 * centred cell puts one logical row across several text lines (and the row label is
 * often on the *middle* line). Needs >= 2 rows to count as a table.
 */
function collectTable(lines: Line[], start: number): { rows: string[][]; consumed: number } | null {
  const first = lines[start];
  if (first.cells.length < 2 || BULLET.test(first.cells[0].text)) return null;
  // Columns are horizontal spans seeded by the first row and widened by every matched cell,
  // so centred or right-aligned columns (whose text starts at a different x each row) still match.
  const cols = first.cells.map((c) => ({ x: c.x, x2: c.x2 }));
  const tol = Math.max(4, first.fontSize * 0.8);
  const colOf = (cell: Cell): number => {
    let best = -1;
    let bestOverlap = 0;
    cols.forEach((col, k) => {
      const overlap = Math.min(cell.x2, col.x2 + tol) - Math.max(cell.x, col.x - tol);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        best = k;
      }
    });
    return best;
  };
  const claim = (cell: Cell) => {
    const k = colOf(cell);
    if (k >= 0) {
      cols[k].x = Math.min(cols[k].x, cell.x);
      cols[k].x2 = Math.max(cols[k].x2, cell.x2);
    }
    return k;
  };

  const member: Line[] = [first];
  let j = start + 1;
  for (; j < lines.length; j++) {
    const l = lines[j];
    if (BULLET.test(l.cells[0]?.text ?? "")) break;
    if (l.fontSize > first.fontSize * 1.3) break; // a heading ends the table
    const assigned = l.cells.map(colOf);
    if (assigned.some((k) => k < 0)) break;
    // Two cells landing in one column means this line's layout doesn't fit the table grid.
    if (new Set(assigned).size !== assigned.length) break;
    if (l.cells.length === 1 && assigned[0] === 0 && estimateRowGap(member[member.length - 1], l, first.fontSize) > 2.5) {
      // A lone left-aligned line after a big gap is usually prose after the table — unless
      // the table clearly continues right after it (a row whose cells wrapped onto one line).
      const next = lines[j + 1];
      const continues = next && next.cells.length >= 2 && next.cells.every((c) => colOf(c) >= 0);
      if (!continues) break;
    }
    l.cells.forEach(claim);
    member.push(l);
  }

  // Group into rows: a vertical gap clearly larger than line spacing starts a new row,
  // as does a second column-0 label landing in a row that already has one.
  const rows: string[][] = [];
  let cur: string[] | null = null;
  for (let k = 0; k < member.length; k++) {
    const l = member[k];
    const gap = k === 0 ? Infinity : estimateRowGap(member[k - 1], l, first.fontSize);
    const hasLabel = l.cells.some((c) => colOf(c) === 0);
    const curHasLabel = cur ? cur[0] !== "" : false;
    if (!cur || gap > 1.45 || (hasLabel && curHasLabel)) {
      cur = Array(cols.length).fill("");
      rows.push(cur);
    }
    for (const c of l.cells) {
      const col = colOf(c);
      cur[col] = (cur[col] + " " + c.text).trim();
    }
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c));
  if (nonEmpty.length < 2) return null;
  return { rows: nonEmpty, consumed: member.length };
}

/** Vertical distance between two lines in units of font size. */
function estimateRowGap(a: Line, b: Line, fontSize: number): number {
  return Math.abs(a.y - b.y) / Math.max(fontSize, 1);
}

/** First cell is a row number or the row is mostly numeric: data, not a header. */
function looksLikeData(row: string[]): boolean {
  return /^\d+\.?$/.test(row[0] ?? "") || row.filter((c) => /^[\d.,%$-]+$/.test(c)).length >= row.length / 2;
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
    if (b.kind === "heading" && prev?.kind === "heading" && prev.page === b.page) {
      prev.text += " " + b.text;
      continue;
    }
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
