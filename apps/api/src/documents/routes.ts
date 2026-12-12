import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import type { DocumentDto } from "@docchat/shared";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { requireAuth } from "../auth/middleware.js";
import { badRequest, notFound } from "../errors.js";
import { detectType } from "./parse/index.js";
import { ingestDocument, removeStoredFile, storagePathFor, writeStoredFile } from "./ingest.js";
import rateLimit from "express-rate-limit";
import type { Document } from "@prisma/client";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes } });
// Each upload costs embedding quota; cap bursts per user.
const uploadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, keyGenerator: (req) => req.userId, standardHeaders: true });

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

export function toDto(d: Document): DocumentDto {
  return {
    id: d.id,
    title: d.title,
    filename: d.filename,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    status: d.status,
    error: d.error,
    summary: d.summary,
    version: d.version,
    pageCount: d.pageCount,
    chunkCount: d.chunkCount,
    tableRows: d.tableRows,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

documentsRouter.get("/", async (req, res, next) => {
  try {
    const docs = await prisma.document.findMany({ where: { userId: req.userId }, orderBy: { createdAt: "desc" } });
    res.json(docs.map(toDto));
  } catch (e) {
    next(e);
  }
});

/** Upload a new document, or pass ?replace=<id> to upload a new version of an existing one. */
documentsRouter.post("/", uploadLimiter, upload.single("file"), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) throw badRequest("No file uploaded (field name must be 'file')");
    const type = detectType(file.mimetype, file.originalname);
    const replaceId = z.string().optional().parse(req.query.replace);
    const title = file.originalname.replace(/\.[^.]+$/, "");

    let doc: Document;
    if (replaceId) {
      const existing = await prisma.document.findFirst({ where: { id: replaceId, userId: req.userId } });
      if (!existing) throw notFound("Document to replace not found");
      if (existing.status === "PROCESSING") throw badRequest("This document is still indexing; wait for it to finish before uploading a new version");
      const storagePath = storagePathFor(req.userId, existing.id, `v${existing.version + 1}.${type}`);
      await writeStoredFile(storagePath, file.buffer);
      // Only the status flips now; filename, size and path switch over when the new version is live.
      doc = await prisma.document.update({ where: { id: existing.id }, data: { status: "PROCESSING", error: null } });
      ingestDocument(doc.id, req.userId, type, file.buffer, {
        storagePath,
        filename: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      }).catch((err) => console.error("[ingest] unexpected failure", err));
      res.status(202).json(toDto(doc));
      return;
    } else {
      doc = await prisma.document.create({
        data: { userId: req.userId, title, filename: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, storagePath: "", version: 0 },
      });
      const storagePath = storagePathFor(req.userId, doc.id, `v1.${type}`);
      await writeStoredFile(storagePath, file.buffer);
      doc = await prisma.document.update({ where: { id: doc.id }, data: { storagePath } });
    }

    // Fire-and-forget; the client polls GET /documents/:id until status leaves PROCESSING.
    ingestDocument(doc.id, req.userId, type, file.buffer).catch((err) => console.error("[ingest] unexpected failure", err));
    res.status(202).json(toDto(doc));
  } catch (e) {
    next(e);
  }
});

documentsRouter.get("/:id", async (req, res, next) => {
  try {
    const doc = await prisma.document.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!doc) throw notFound();
    res.json(toDto(doc));
  } catch (e) {
    next(e);
  }
});

/** Hard delete: rows cascade to chunks (and their embeddings); the file is unlinked from disk. */
documentsRouter.delete("/:id", async (req, res, next) => {
  try {
    const doc = await prisma.document.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!doc) throw notFound();
    await prisma.document.delete({ where: { id: doc.id } });
    await removeStoredFile(doc.storagePath);
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});
