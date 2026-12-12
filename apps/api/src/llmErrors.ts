/** Gemini errors arrive as a JSON blob inside .message. Pull out what a person needs to know. */
export interface LlmErrorInfo {
  status: number | null;
  message: string;
  /** true when a per-day free-tier quota was hit (retrying soon will not help) */
  dailyQuota: boolean;
  /** seconds the API asked us to wait, if it said */
  retryAfterSec: number | null;
}

export function parseLlmError(e: unknown): LlmErrorInfo {
  const raw = (e as Error)?.message ?? String(e);
  let status: number | null = null;
  let message = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string } };
    status = parsed.error?.code ?? null;
    message = parsed.error?.message ?? raw;
  } catch {
    const m = /\b(4\d\d|5\d\d)\b/.exec(raw);
    status = m ? Number(m[1]) : null;
  }
  const dailyQuota = status === 429 && /PerDay|per day/i.test(raw);
  const retry = /retryDelay\\?":\s*\\?"(\d+)s/.exec(raw) ?? /retry in (\d+(?:\.\d+)?)s/i.exec(raw);
  return { status, message, dailyQuota, retryAfterSec: retry ? Math.ceil(Number(retry[1])) : null };
}

export function friendlyLlmMessage(e: unknown): string {
  const info = parseLlmError(e);
  if (info.status === 429 && info.dailyQuota) return "The AI provider's free daily quota is used up for every configured model. It resets at midnight Pacific time; add a paid key or another model in GEMINI_FALLBACK_MODELS to keep going.";
  if (info.status === 429) return "The AI provider is rate-limiting requests right now. Wait a few seconds and try again.";
  if (info.status === 400 && /API key/i.test(info.message)) return "The Gemini API key is missing or invalid. Check GEMINI_API_KEY in .env.";
  if (info.status === 404) return "The configured Gemini model is not available to this key. Check GEMINI_CHAT_MODEL in .env.";
  return info.message.slice(0, 300);
}
