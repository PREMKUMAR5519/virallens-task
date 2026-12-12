import path from "node:path";
import dotenv from "dotenv";

// One .env at the repo root serves both apps in dev; in Docker the env comes from compose.
dotenv.config({ path: [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "../../.env")] });

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name} (see .env.example)`);
  return v;
}

if (process.env.NODE_ENV === "production" && /change-me/i.test(process.env.JWT_SECRET ?? "")) {
  throw new Error("JWT_SECRET still has the placeholder value from .env.example; set a long random string");
}

export const config = {
  port: Number(process.env.API_PORT ?? process.env.PORT ?? 4000), // Cloud Run injects PORT
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
  jwtSecret: required("JWT_SECRET"),
  geminiApiKey: required("GEMINI_API_KEY"),
  chatModel: process.env.GEMINI_CHAT_MODEL ?? "gemini-3.5-flash",
  summaryModel: process.env.GEMINI_SUMMARY_MODEL ?? "gemini-3.5-flash-lite",
  /** Tried in order when the previous model's free-tier daily quota is exhausted. */
  fallbackModels: (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.5-flash-lite,gemini-3.1-flash-lite")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  embedModel: process.env.GEMINI_EMBED_MODEL ?? "gemini-embedding-001",
  embedDimensions: Number(process.env.EMBED_DIMENSIONS ?? 768),
  uploadDir: process.env.UPLOAD_DIR ?? "./uploads",
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 25) * 1024 * 1024,
  /** Cosine similarity below this is treated as "nothing relevant found". */
  minRetrievalScore: Number(process.env.RETRIEVAL_MIN_SCORE ?? 0.5),
  topK: Number(process.env.RETRIEVAL_TOP_K ?? 8),
  /** If everything in scope fits under this many tokens, send all of it instead of top-K. */
  fullReadTokenBudget: Number(process.env.FULL_READ_TOKEN_BUDGET ?? 24000),
  isProd: process.env.NODE_ENV === "production",
};
