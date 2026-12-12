import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import type { ChatEvent, Citation, ConversationDto, MessageDto } from "@docchat/shared";
import { NOT_FOUND_ANSWER } from "@docchat/shared";
import { prisma } from "../db.js";
import { requireAuth } from "../auth/middleware.js";
import { notFound } from "../errors.js";
import { streamText } from "../gemini.js";
import { friendlyLlmMessage } from "../llmErrors.js";
import { retrieve } from "./retrieve.js";
import { SYSTEM_PROMPT, buildUserPrompt, citedNumbers } from "./prompt.js";
import type { Message } from "@prisma/client";

export const chatRouter = Router();
chatRouter.use(requireAuth);
// One question = one embedding call + one generation; keep a single user from draining the shared quota.
const askLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, keyGenerator: (req) => req.userId, standardHeaders: true });

const askSchema = z.object({
  question: z.string().trim().min(1).max(4000),
  conversationId: z.string().optional(),
  documentIds: z.array(z.string()).max(50).optional(),
});

function toMessageDto(m: Message): MessageDto {
  return {
    id: m.id,
    role: m.role as "user" | "assistant",
    content: m.content,
    citations: (m.citations as unknown as Citation[] | null) ?? [],
    grounded: m.grounded,
    createdAt: m.createdAt.toISOString(),
  };
}

chatRouter.get("/conversations", async (req, res, next) => {
  try {
    const rows = await prisma.conversation.findMany({ where: { userId: req.userId }, orderBy: { createdAt: "desc" }, take: 50 });
    const out: ConversationDto[] = rows.map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt.toISOString() }));
    res.json(out);
  } catch (e) {
    next(e);
  }
});

chatRouter.get("/conversations/:id", async (req, res, next) => {
  try {
    const conv = await prisma.conversation.findFirst({
      where: { id: req.params.id, userId: req.userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!conv) throw notFound();
    res.json({ id: conv.id, title: conv.title, createdAt: conv.createdAt.toISOString(), messages: conv.messages.map(toMessageDto) });
  } catch (e) {
    next(e);
  }
});

chatRouter.delete("/conversations/:id", async (req, res, next) => {
  try {
    const conv = await prisma.conversation.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!conv) throw notFound();
    await prisma.conversation.delete({ where: { id: conv.id } });
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

/** Streams the answer as server-sent events: sources -> token* -> done. */
chatRouter.post("/", askLimiter, async (req, res, next) => {
  let started = false;
  let createdConversationId: string | null = null;
  let userMessageId: string | null = null;
  const send = (ev: ChatEvent) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  try {
    const { question, conversationId, documentIds } = askSchema.parse(req.body);
    const userId = req.userId;

    const conv = conversationId
      ? await prisma.conversation.findFirst({ where: { id: conversationId, userId }, include: { messages: { orderBy: { createdAt: "desc" }, take: 6 } } })
      : await prisma.conversation.create({ data: { userId, title: question.slice(0, 80) }, include: { messages: true } });
    if (!conv) throw notFound("Conversation not found");
    if (!conversationId) createdConversationId = conv.id;

    // Refuse to answer about documents the user doesn't own, even if ids are guessed.
    if (documentIds?.length) {
      const owned = await prisma.document.count({ where: { id: { in: documentIds }, userId } });
      if (owned !== documentIds.length) throw notFound("One or more documents not found");
    }

    userMessageId = (await prisma.message.create({ data: { conversationId: conv.id, role: "user", content: question } })).id;

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    started = true;

    const sources = await retrieve(userId, question, documentIds);
    send({ type: "sources", citations: sources });

    let answer = "";
    if (sources.length === 0) {
      answer = NOT_FOUND_ANSWER;
      send({ type: "token", text: answer });
    } else {
      const history = conv.messages
        .slice()
        .reverse()
        .filter((m) => m.role !== "user" || m.content !== question)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }));
      for await (const t of streamText(SYSTEM_PROMPT, buildUserPrompt(question, sources, history))) {
        answer += t;
        send({ type: "token", text: t });
      }
    }

    const used = citedNumbers(answer);
    const citations = sources.filter((s) => used.has(s.n));
    const isRefusal = answer.trim().startsWith(NOT_FOUND_ANSWER.slice(0, 30));
    // An answer with no citations that isn't the refusal phrase is a hallucination risk; flag it.
    const grounded = isRefusal || citations.length > 0;

    const saved = await prisma.message.create({
      data: { conversationId: conv.id, role: "assistant", content: answer, citations: JSON.parse(JSON.stringify(citations)), grounded },
    });
    send({ type: "done", message: toMessageDto(saved), conversationId: conv.id });
    res.end();
  } catch (e) {
    // Don't leave a question hanging with no answer in the history.
    if (userMessageId) await prisma.message.delete({ where: { id: userMessageId } }).catch(() => {});
    if (createdConversationId) await prisma.conversation.delete({ where: { id: createdConversationId } }).catch(() => {});
    if (!started) return next(e);
    send({ type: "error", message: e instanceof Error && /error/.test(e.message) ? friendlyLlmMessage(e) : ((e as Error).message ?? "Something went wrong") });
    res.end();
  }
});
