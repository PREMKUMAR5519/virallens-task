import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from "@google/genai";
import { config } from "./config.js";
import { parseLlmError } from "./llmErrors.js";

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

/**
 * Gemini 3.x "thinks" by default, which adds 20-30s of latency per answer. For grounded
 * extraction from supplied sources that buys nothing, so we turn it down. The lite models
 * reject thinkingBudget and want thinkingLevel instead.
 */
function thinkingFor(model: string): ThinkingConfig {
  return /lite/.test(model) ? { thinkingLevel: ThinkingLevel.MINIMAL } : { thinkingBudget: 0 };
}

/**
 * Free-tier Gemini has small *per-day* quotas per model (20/day on 3.5-flash when measured).
 * When a model reports its daily quota is gone we remember that until the API's retry hint
 * (or an hour) and move down the chain, so one busy afternoon doesn't take the product down.
 */
const exhaustedUntil = new Map<string, number>();

function candidateModels(primary: string): string[] {
  const chain = [primary, ...config.fallbackModels.filter((m) => m !== primary)];
  const now = Date.now();
  const live = chain.filter((m) => (exhaustedUntil.get(m) ?? 0) <= now);
  return live.length ? live : chain; // all exhausted: try anyway so the user gets the real error
}

async function withModelChain<T>(primary: string, run: (model: string) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (const model of candidateModels(primary)) {
    try {
      return await withRetry(() => run(model));
    } catch (e) {
      lastErr = e;
      const info = parseLlmError(e);
      if (!(info.status === 429 && info.dailyQuota)) throw e;
      exhaustedUntil.set(model, Date.now() + (info.retryAfterSec ?? 3600) * 1000);
      console.warn(`[gemini] ${model} daily quota exhausted; falling back`);
    }
  }
  throw lastErr;
}

export async function generateText(system: string, user: string, opts: { model?: string; temperature?: number } = {}): Promise<string> {
  const res = await withModelChain(opts.model ?? config.chatModel, (model) =>
    ai.models.generateContent({
      model,
      contents: user,
      config: { systemInstruction: system, temperature: opts.temperature ?? 0.2, thinkingConfig: thinkingFor(model) },
    }),
  );
  return res.text ?? "";
}

export async function* streamText(system: string, user: string, temperature = 0.1) {
  const stream = await withModelChain(config.chatModel, (model) =>
    ai.models.generateContentStream({
      model,
      contents: user,
      config: { systemInstruction: system, temperature, thinkingConfig: thinkingFor(model) },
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
      const info = parseLlmError(e);
      const retryable = (info.status === 429 && !info.dailyQuota) || info.status === 503 || /fetch failed/i.test(msg);
      if (!retryable || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i));
    }
  }
  throw lastErr;
}

export function toVectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}
