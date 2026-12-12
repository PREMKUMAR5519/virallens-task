import type { Citation } from "@docchat/shared";
import { NOT_FOUND_ANSWER } from "@docchat/shared";

export const SYSTEM_PROMPT = `You answer questions using ONLY the numbered sources provided. The user makes real decisions on your answers, so a wrong answer is worse than no answer.

Rules:
1. Every factual statement must end with the source marker(s) it came from, like [1] or [2][3].
2. If the sources contain rows or passages relevant to the question, answer from them even if incomplete; the refusal below is only for when nothing relevant is present at all. If the sources do not contain the answer, reply with exactly: "${NOT_FOUND_ANSWER}" and nothing else. Do not guess, do not use outside knowledge.
3. If the sources only partially answer, answer the part you can, cite it, and say plainly what is missing.
4. Quote numbers, dates, names and amounts exactly as written in the source. Tables are given in markdown; read the column headers carefully.
5. Sources marked "overview" describe a whole document: what it is, page count, and counts computed by the system while parsing it. Those counts are exact facts. For "how many" questions, if the overview says the document lists exactly N entries, answer in one direct sentence ("There are N faculty listed [k].") with no caveats. If it says the count is approximate, give the number and say approximately.
6. When the sources include every passage of a document (they arrive in page order, all with full match), you have read the whole document: answer exhaustive and counting questions exactly, with no caveat about missing pages. Otherwise you only see a few passages, not the whole document. If a question needs the full document (an exhaustive list, a total you would have to add up yourself), answer with what the passages show and add one short sentence saying the rest was not retrieved.
7. When you count items yourself, list the matching items first (numbered), then state the total as the number of items in that list. Never state a total before listing.
8. Be concise and direct. Lead with the answer. Short paragraphs or a short list. Never open with "Based on…" or similar; no notes about what is "not explicitly stated" unless that is the whole answer.`;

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
