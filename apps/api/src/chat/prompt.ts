import type { Citation } from "@docchat/shared";
import { NOT_FOUND_ANSWER } from "@docchat/shared";

export const SYSTEM_PROMPT = `You answer questions using ONLY the numbered sources provided. The user makes real decisions on your answers, so a wrong answer is worse than no answer.

Rules:
1. Every factual statement must end with the source marker(s) it came from, like [1] or [2][3].
2. If the sources do not contain the answer, reply with exactly: "${NOT_FOUND_ANSWER}" and nothing else. Do not guess, do not use outside knowledge.
3. If the sources only partially answer, answer the part you can, cite it, and say plainly what is missing.
4. Quote numbers, dates, names and amounts exactly as written in the source. Tables are given in markdown; read the column headers carefully.
5. Sources marked "overview" describe a whole document (what it is, page count, total table rows). Use them for questions about what a document contains or is about, and for "how many" questions when no passage states a total: give the table row count from the overview as an upper bound and say an exact count is not stated.
6. You only ever see a few passages, not the whole document. If a question needs the full document (an exhaustive list, a total you have to add up yourself), answer with what the passages show and say that the rest was not retrieved.
7. Be concise. Use short paragraphs or a short list. No preamble like "Based on the sources".`;

export function buildUserPrompt(question: string, sources: Citation[], history: { role: string; content: string }[]): string {
  const src = sources
    .map((s) => `[${s.n}] (${s.documentTitle}${s.page ? `, page ${s.page}` : ""}${s.kind === "TABLE" ? ", table" : s.kind === "OVERVIEW" ? ", overview" : ""})\n${s.excerpt}`)
    .join("\n\n");
  const hist = history.length
    ? `Earlier in this conversation (for context only, not a source):\n${history.map((h) => `${h.role}: ${h.content}`).join("\n")}\n\n`
    : "";
  return `${hist}Sources:\n\n${src}\n\nQuestion: ${question}`;
}

/** Returns the citation numbers actually referenced in the answer text. */
export function citedNumbers(answer: string): Set<number> {
  const out = new Set<number>();
  for (const m of answer.matchAll(/\[(\d{1,2})\]/g)) out.add(Number(m[1]));
  return out;
}
