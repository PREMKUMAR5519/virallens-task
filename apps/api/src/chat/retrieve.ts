import { Prisma } from "@prisma/client";
import type { Citation } from "@docchat/shared";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { embedQuery, toVectorLiteral } from "../gemini.js";
import { describeStats, type DocStats } from "../documents/ingest.js";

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
  const docFilter =
    documentIds && documentIds.length > 0
      ? Prisma.sql`AND c."documentId" IN (${Prisma.join(documentIds)})`
      : Prisma.empty;

  // Full-read mode: a small corpus is cheaper to read whole than to retrieve from, and it makes
  // exhaustive questions ("how many professors", "list every…") answerable exactly. Top-K RAG
  // is for when the corpus outgrows the budget, not a ritual.
  const [{ total }] = await prisma.$queryRaw<{ total: bigint | number }[]>`
    SELECT COALESCE(SUM(c."tokenCount"), 0) AS total
    FROM "Chunk" c JOIN "Document" d ON d.id = c."documentId"
    WHERE c."userId" = ${userId} AND d."userId" = ${userId} AND d.status = 'READY' AND c.version = d.version ${docFilter}`;
  if (Number(total) > 0 && Number(total) <= config.fullReadTokenBudget) {
    const [all, overviews] = await Promise.all([
      prisma.$queryRaw<Row[]>`
        SELECT c.id, c."documentId", d.title AS "documentTitle", c.page, c.kind, c.content, 1::float AS score
        FROM "Chunk" c JOIN "Document" d ON d.id = c."documentId"
        WHERE c."userId" = ${userId} AND d."userId" = ${userId} AND d.status = 'READY' AND c.version = d.version ${docFilter}
        ORDER BY d."createdAt", c.ordinal`,
      overviewSources(userId, documentIds),
    ]);
    return [...all.map(toCitation), ...overviews].map((c, i) => ({ ...c, n: i + 1 }));
  }

  const [qv, overviews] = await Promise.all([embedQuery(question).then(toVectorLiteral), overviewSources(userId, documentIds)]);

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

  const passages = rows.filter((r) => r.score >= config.minRetrievalScore).map(toCitation);
  // Overviews go last so passage numbering is stable and specific evidence is seen first.
  return [...passages, ...overviews].map((c, i) => ({ ...c, n: i + 1 }));
}

function toCitation(r: Row): Omit<Citation, "n"> {
  return {
    chunkId: r.id,
    documentId: r.documentId,
    documentTitle: r.documentTitle,
    page: r.page,
    kind: r.kind,
    excerpt: r.content,
    score: Number(Number(r.score).toFixed(3)),
  };
}

/**
 * One synthetic source per document: its generated summary plus hard counts from ingestion.
 * This is what lets "what is this document?" and "how many rows does it list?" get an honest,
 * cited answer instead of a refusal, because no single passage ever resembles those questions.
 */
async function overviewSources(userId: string, documentIds?: string[]): Promise<Omit<Citation, "n">[]> {
  const docs = await prisma.document.findMany({
    where: { userId, status: "READY", ...(documentIds?.length ? { id: { in: documentIds } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 12,
  });
  return docs.map((d) => ({
    chunkId: `overview:${d.id}:${d.version}`,
    documentId: d.id,
    documentTitle: d.title,
    page: null,
    kind: "OVERVIEW" as const,
    excerpt: [
      `Document overview for "${d.title}" (${d.filename}, version ${d.version}).`,
      d.pageCount ? `${d.pageCount} pages.` : null,
      `${d.chunkCount} indexed passages.`,
      d.stats ? describeStats(d.stats as unknown as DocStats) : d.tableRows > 0 ? `Tables contain ${d.tableRows} rows in total.` : "No tables detected.",
      d.summary ? `Summary: ${d.summary}` : null,
    ]
      .filter(Boolean)
      .join(" "),
    score: 1,
  }));
}
