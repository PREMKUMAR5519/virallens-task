import mammoth from "mammoth";
import type { Block, ParsedDocument } from "./types.js";

export async function parseDocx(buffer: Buffer): Promise<ParsedDocument> {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  return { blocks: htmlToBlocks(html), pageCount: null };
}

export function parsePlainText(text: string): ParsedDocument {
  const blocks: Block[] = [];
  for (const para of text.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const t = para.trim();
    if (!t) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(t);
    if (heading && !t.includes("\n")) blocks.push({ kind: "heading", text: heading[1], page: null });
    else if (/^\|.*\|\s*\n\|[\s:|-]+\|/.test(t)) blocks.push({ kind: "table", markdown: t, page: null, rows: t.split("\n").length - 2 });
    else blocks.push({ kind: "paragraph", text: t, page: null });
  }
  return { blocks, pageCount: null };
}

/** Minimal HTML -> blocks; enough for what mammoth emits (p, h1-h6, li, table). */
function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const re = /<(h[1-6]|p|li|table)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[1].toLowerCase();
    if (tag === "table") {
      const rows = [...m[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((tr) =>
        [...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((td) => strip(td[1])),
      );
      if (rows.length === 0) continue;
      const w = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${[...r, ...Array(w - r.length).fill("")].join(" | ")} |`;
      const md = [line(rows[0]), `| ${Array(w).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
      blocks.push({ kind: "table", markdown: md, page: null, rows: rows.length });
      continue;
    }
    const text = strip(m[2]);
    if (!text) continue;
    if (tag.startsWith("h")) blocks.push({ kind: "heading", text, page: null });
    else blocks.push({ kind: "paragraph", text: tag === "li" ? `- ${text}` : text, page: null });
  }
  return blocks;
}

function strip(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}
