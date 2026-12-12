/** A parsed document is a flat list of blocks in reading order. */
export type Block =
  | { kind: "heading"; text: string; page: number | null }
  | { kind: "paragraph"; text: string; page: number | null }
  | { kind: "table"; markdown: string; page: number | null; rows: number };

export interface ParsedDocument {
  blocks: Block[];
  pageCount: number | null;
}
