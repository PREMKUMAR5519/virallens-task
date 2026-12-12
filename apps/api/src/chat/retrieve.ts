import { Prisma } from "@prisma/client";
import type { Citation } from "@docchat/shared";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { embedQuery, toVectorLiteral } from "../gemini.js";

interface Row {
  id: string;
  documentId: string;
  documentTitle: string;
  page: number | null;
  kind: "TEXT" | "TABLE";
  content: string;
  score: number;
}

/**
 * Vector search scoped to one user. The WHERE clause is the tenant boundary:
 * userId on the chunk row itself, document READY, and chunk.version == document.version
 * so a superseded upload can never surface.
 */
export async function retrieve(userId: string, question: string, documentIds?: string[]): Promise<Citation[]> {
  const qv = toVectorLiteral(await embedQuery(question));
  const docFilter =
    documentIds && documentIds.length > 0
      ? Prisma.sql`AND c."documentId" IN (${Prisma.join(documentIds)})`
      : Prisma.empty;

  const rows = await prisma.$queryRaw<Row[]>`
    SELECT c.id, c."documentId", d.title AS "documentTitle", c.page, c.kind, c.content,
           1 - (c.embedding <=> ${qv}::vector) AS score
    FROM "Chunk" c
    JOIN "Document" d ON d.id = c."documentId"
    WHERE c."userId" = ${userId}
      AND d."userId" = ${userId}
      AND d.status = 'READY'
      AND c.version = d.version
      ${docFilter}
    ORDER BY c.embedding <=> ${qv}::vector
    LIMIT ${config.topK}`;

  return rows
    .filter((r) => r.score >= config.minRetrievalScore)
    .map((r, i) => ({
      n: i + 1,
      chunkId: r.id,
      documentId: r.documentId,
      documentTitle: r.documentTitle,
      page: r.page,
      kind: r.kind,
      excerpt: r.content,
      score: Number(r.score.toFixed(3)),
    }));
}
