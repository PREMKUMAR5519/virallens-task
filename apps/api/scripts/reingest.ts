/**
 * Re-run parsing/chunking/embedding for stored documents, e.g. after a parser upgrade.
 *   pnpm --filter api reingest            # every READY/FAILED document
 *   pnpm --filter api reingest <docId>    # one document
 * Uses the same versioned swap as an upload: the old chunks stay live until the new ones are ready.
 */
import fs from "node:fs/promises";
import { prisma } from "../src/db.js";
import { ingestDocument } from "../src/documents/ingest.js";
import { detectType } from "../src/documents/parse/index.js";

const target = process.argv[2];
const docs = await prisma.document.findMany({ where: target ? { id: target } : {} });
for (const d of docs) {
  try {
    const buf = await fs.readFile(d.storagePath);
    await prisma.document.update({ where: { id: d.id }, data: { status: "PROCESSING" } });
    await ingestDocument(d.id, d.userId, detectType(d.mimeType, d.filename), buf);
    const after = await prisma.document.findUnique({ where: { id: d.id } });
    console.log(`${d.title}: ${after?.status} v${after?.version} ${after?.chunkCount} chunks, ${after?.tableRows} table rows ${after?.error ? "- " + after.error : ""}`);
  } catch (e) {
    console.log(`${d.title}: skipped (${(e as Error).message})`);
  }
}
await prisma.$disconnect();
