import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { ZodError } from "zod";
import { config } from "./config.js";
import { HttpError } from "./errors.js";
import { authRouter } from "./auth/routes.js";
import { documentsRouter } from "./documents/routes.js";
import { chatRouter } from "./chat/routes.js";
import { prisma } from "./db.js";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.use(cors({ origin: config.webOrigin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});
app.use("/api/auth", authRouter);
app.use("/api/documents", documentsRouter);
app.use("/api/chat", chatRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues.map((i) => i.message).join("; ") });
  const anyErr = err as { code?: string; message?: string };
  if (anyErr.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: `File too large (max ${config.maxUploadBytes / 1024 / 1024} MB)` });
  console.error(err);
  res.status(500).json({ error: "Internal error" });
});

// Background work (ingestion) must never take the server down with it.
process.on("unhandledRejection", (reason) => console.error("[unhandledRejection]", reason));

app.listen(config.port, () => console.log(`api listening on :${config.port}`));
