import { GoogleGenAI } from "@google/genai";
import { config } from "./config.js";

export const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });

const EMBED_BATCH = 50;

async function embedBatch(texts: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") {
  const res = await ai.models.embedContent({
    model: config.embedModel,
    contents: texts,
    config: { taskType, outputDimensionality: config.embedDimensions },
  });
  const vectors = (res.embeddings ?? []).map((e) => e.values ?? []);
  if (vectors.length !== texts.length) {
    throw new Error(`Embedding count mismatch: asked ${texts.length}, got ${vectors.length}`);
  }
  return vectors.map(normalise);
}

/** Gemini vectors at reduced dimensionality are not unit-length; normalise so cosine distance is meaningful. */
function normalise(v: number[]): number[] {
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    out.push(...(await withRetry(() => embedBatch(texts.slice(i, i + EMBED_BATCH), "RETRIEVAL_DOCUMENT"))));
  }
  return out;
}

export async function embedQuery(text: string): Promise<number[]> {
  const [v] = await withRetry(() => embedBatch([text], "RETRIEVAL_QUERY"));
  return v;
}

export async function generateText(system: string, user: string, temperature = 0.2): Promise<string> {
  const res = await withRetry(() =>
    ai.models.generateContent({
      model: config.chatModel,
      contents: user,
      config: { systemInstruction: system, temperature },
    }),
  );
  return res.text ?? "";
}

export async function* streamText(system: string, user: string, temperature = 0.1) {
  const stream = await withRetry(() =>
    ai.models.generateContentStream({
      model: config.chatModel,
      contents: user,
      config: { systemInstruction: system, temperature },
    }),
  );
  for await (const chunk of stream) {
    const t = chunk.text;
    if (t) yield t;
  }
}

/** Free-tier Gemini returns 429/503 under burst; back off a few times before giving up. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error).message ?? e);
      const retryable = /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|fetch failed/i.test(msg);
      if (!retryable || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i));
    }
  }
  throw lastErr;
}

export function toVectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}
