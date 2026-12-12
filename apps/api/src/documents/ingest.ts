import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { embedDocuments, generateText, toVectorLiteral } from "../gemini.js";
import { parseFile } from "./parse/index.js";
import { chunkBlocks } from "./chunk.js";
import { friendlyLlmMessage } from "../llmErrors.js";
import type { Block } from "./parse/types.js";

/**
 * Parse -> chunk -> embed -> summarise, then atomically swap the new version in.
 * Runs in the background after the upload request has already returned 202.
 * `userId` is passed explicitly so every write is scoped to the owner.
 */
export interface Replacement {
  storagePath: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export async function ingestDocument(documentId: string, userId: string, type: string, buffer: Buffer, replacement?: Replacement): Promise<void> {
  const doc = await prisma.document.findFirst({ where: { id: documentId, userId } });
  if (!doc) return;
  const newVersion = doc.version + 1;
  const previousPath = doc.storagePath;

  try {
    const parsed = await parseFile(type, buffer);
    const drafts = chunkBlocks(parsed.blocks);
    if (drafts.length === 0) throw new Error("No readable text found. Scanned PDFs need OCR, which isn't supported yet.");

    const stats = tableStats(parsed.blocks, parsed.pageCount);
    const vectors = await embedDocuments(drafts.map((d) => d.content));
    const summary = await summarise(doc.title, drafts.map((d) => d.content), stats);

    await prisma.$transaction(async (tx) => {
      // Insert new-version chunks first; until the version flips, retrieval still sees the old ones.
      for (let i = 0; i < drafts.length; i++) {
        const d = drafts[i];
        await tx.$executeRaw`
          INSERT INTO "Chunk" ("id","documentId","userId","version","ordinal","page","kind","content","tokenCount","embedding")
          VALUES (${cuid()}, ${documentId}, ${userId}, ${newVersion}, ${d.ordinal}, ${d.page}, ${d.kind}::"ChunkKind",
                  ${d.content}, ${d.tokenCount}, ${toVectorLiteral(vectors[i])}::vector)`;
      }
      await tx.document.update({
        where: { id: documentId },
        data: {
          status: "READY",
          error: null,
          version: newVersion,
          summary,
          pageCount: parsed.pageCount,
          chunkCount: drafts.length,
          tableRows: stats.rows,
          stats: JSON.parse(JSON.stringify(stats)),
          // File metadata flips to the new upload only now, together with the chunks.
          ...(replacement ?? {}),
        },
      });
      // Old version is gone the moment the new one is live.
      await tx.chunk.deleteMany({ where: { documentId, userId, version: { lt: newVersion } } });
    });
    if (replacement && previousPath && previousPath !== replacement.storagePath) await removeStoredFile(previousPath);
  } catch (e) {
    const message = friendlyLlmMessage(e);
    // A failed re-upload keeps the previous version live and discards the new file;
    // a failed first upload is marked FAILED so the user can see why and retry.
    if (replacement) await removeStoredFile(replacement.storagePath);
    // The document may have been deleted while we were working; that is not an error.
    await prisma.document
      .updateMany({
        where: { id: documentId, userId },
        data: doc.chunkCount > 0 ? { status: "READY", error: `Re-upload failed: ${message}` } : { status: "FAILED", error: message },
      })
      .catch((err) => console.error("[ingest] could not record failure", err));
  }
}

export interface DocStats {
  pages: number | null;
  tables: number;
  /** data rows across all tables (header/separator rows excluded) */
  rows: number;
  /** rows whose first cell is an integer serial number */
  numberedRows: number;
  minSerial: number | null;
  maxSerial: number | null;
  /** true when serials run 1..N with no gaps or duplicates: the count is exact */
  continuous: boolean;
}

/**
 * Counting is something an LLM over a handful of retrieved chunks cannot do reliably, so we
 * count deterministically at ingestion. "S.No"-style first columns are the common case in
 * lists of people, assets, invoices; a continuous 1..N run gives an exact item count.
 */
export function tableStats(blocks: Block[], pages: number | null): DocStats {
  const serials: number[] = [];
  let rows = 0;
  let tables = 0;
  for (const b of blocks) {
    if (b.kind !== "table") continue;
    tables++;
    const lines = b.markdown.split("\n").filter((l) => l.startsWith("|") && !/^\|\s*-{3,}/.test(l));
    for (const l of lines) {
      const first = l.split("|")[1]?.trim() ?? "";
      if (/^\d{1,6}\.?$/.test(first)) serials.push(Number.parseInt(first, 10));
    }
    rows += lines.length;
  }
  const uniq = [...new Set(serials)].sort((a, b) => a - b);
  const minSerial = uniq[0] ?? null;
  const maxSerial = uniq[uniq.length - 1] ?? null;
  const continuous = uniq.length > 0 && minSerial === 1 && maxSerial === uniq.length && uniq.length === serials.length;
  return { pages, tables, rows, numberedRows: serials.length, minSerial, maxSerial, continuous };
}

export function describeStats(s: DocStats): string {
  if (s.tables === 0) return "No tables detected.";
  const parts = [`${s.tables} table${s.tables === 1 ? "" : "s"} with ${s.rows} rows in total.`];
  if (s.numberedRows > 0 && s.continuous) {
    parts.push(`The rows are numbered 1 to ${s.maxSerial} with no gaps, so the document lists exactly ${s.maxSerial} entries.`);
  } else if (s.numberedRows > 0) {
    parts.push(`${s.numberedRows} rows carry serial numbers (${s.minSerial} to ${s.maxSerial}); the numbering is not continuous, so treat ${s.maxSerial} as approximate.`);
  }
  return parts.join(" ");
}

async function summarise(title: string, chunks: string[], stats: DocStats): Promise<string> {
  // Sample from across the document, not just the start, so a long report's summary isn't just its cover page.
  const budget = 12000;
  const step = Math.max(1, Math.floor(chunks.length / 12));
  let sample = "";
  for (let i = 0; i < chunks.length && sample.length < budget; i += step) sample += chunks[i].slice(0, 1200) + "\n---\n";
  try {
    const out = await generateText(
      "You summarise documents for someone who has not read them. Write 2-3 plain sentences: what kind of document it is, what it covers, and anything notable (dates, parties, amounts). If the document is mainly a list or table, say what each row represents. Only state what the excerpts show; do not guess totals. No preamble.",
      `Document title: ${title}\nStats: ${stats.pages ?? "?"} pages. ${describeStats(stats)}\n\nExcerpts:\n${sample}`,
      { model: config.summaryModel },
    );
    return out.trim();
  } catch {
    return "";
  }
}

export async function removeStoredFile(storagePath: string) {
  try {
    await fs.unlink(storagePath);
  } catch {
    /* already gone */
  }
}

export function storagePathFor(userId: string, documentId: string, ext: string) {
  return path.join(config.uploadDir, userId, `${documentId}.${ext}`);
}

export async function writeStoredFile(p: string, buffer: Buffer) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, buffer);
}

function cuid() {
  return randomUUID();
}

export type { Prisma };
