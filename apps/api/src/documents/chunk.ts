import type { Block } from "./parse/types.js";

export interface ChunkDraft {
  ordinal: number;
  page: number | null;
  kind: "TEXT" | "TABLE";
  content: string;
  tokenCount: number;
}

const TARGET_TOKENS = 450;
const MAX_TABLE_TOKENS = 1200;

/** Rough but fast: ~4 chars per token for English prose. */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/**
 * Prose is packed into ~450-token chunks that never cross a heading, with the current
 * heading prepended for context. Tables are their own chunk (split by rows only when huge,
 * header repeated) so a number is never separated from its column label.
 */
export function chunkBlocks(blocks: Block[]): ChunkDraft[] {
  const chunks: ChunkDraft[] = [];
  let heading = "";
  let buf: string[] = [];
  let bufPage: number | null = null;
  let bufTokens = 0;

  const flush = () => {
    if (buf.length === 0) return;
    const body = buf.join("\n\n");
    const content = heading ? `${heading}\n\n${body}` : body;
    chunks.push({ ordinal: chunks.length, page: bufPage, kind: "TEXT", content, tokenCount: estimateTokens(content) });
    // keep the last paragraph as overlap so a sentence split across chunks is still findable
    const last = buf[buf.length - 1];
    buf = estimateTokens(last) < TARGET_TOKENS / 3 ? [last] : [];
    bufTokens = buf.reduce((s, p) => s + estimateTokens(p), 0);
  };

  for (const b of blocks) {
    if (b.kind === "heading") {
      flush();
      buf = [];
      bufTokens = 0;
      heading = b.text;
      bufPage = b.page;
      continue;
    }
    if (b.kind === "table") {
      flush();
      buf = [];
      bufTokens = 0;
      for (const part of splitTable(b.markdown)) {
        const content = heading ? `${heading}\n\n${part}` : part;
        chunks.push({ ordinal: chunks.length, page: b.page, kind: "TABLE", content, tokenCount: estimateTokens(content) });
      }
      continue;
    }
    const t = estimateTokens(b.text);
    if (bufTokens + t > TARGET_TOKENS && buf.length > 0) flush();
    if (buf.length === 0) bufPage = b.page;
    buf.push(b.text);
    bufTokens += t;
  }
  flush();
  return chunks.filter((c) => c.content.trim().length > 0);
}

function splitTable(md: string): string[] {
  if (estimateTokens(md) <= MAX_TABLE_TOKENS) return [md];
  const lines = md.split("\n");
  const header = lines.slice(0, 2);
  const rows = lines.slice(2);
  const out: string[] = [];
  let cur: string[] = [];
  for (const r of rows) {
    cur.push(r);
    if (estimateTokens([...header, ...cur].join("\n")) > MAX_TABLE_TOKENS) {
      out.push([...header, ...cur].join("\n"));
      cur = [];
    }
  }
  if (cur.length) out.push([...header, ...cur].join("\n"));
  return out;
}
