"use client";

import { useEffect, useRef, useState } from "react";
import type { Citation, ConversationDto, DocumentDto, MessageDto } from "@docchat/shared";
import { api, ApiError, ask } from "@/lib/api";
import { MessageBubble } from "./MessageBubble";

interface Props {
  documents: DocumentDto[];
  scopeIds: string[];
  onCite: (c: Citation) => void;
  activeCitation?: string;
}

type Draft = Pick<MessageDto, "role" | "content" | "citations" | "grounded"> & { id: string; pending?: boolean };

const SUGGESTIONS = [
  "Summarise the key points of my documents.",
  "What dates or deadlines are mentioned?",
  "List every amount of money mentioned, with its context.",
];

export function Chat({ documents, scopeIds, onCite, activeCitation }: Props) {
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Draft[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  const readyDocs = documents.filter((d) => d.status === "READY");

  useEffect(() => {
    api.conversations().then(setConversations).catch(() => {});
  }, []);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function openConversation(id: string) {
    try {
      const c = await api.conversation(id);
      setConversationId(c.id);
      setMessages(c.messages.map((m) => ({ ...m })));
      setShowHistory(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load conversation");
    }
  }

  function newConversation() {
    abort.current?.abort();
    setConversationId(null);
    setMessages([]);
    setError(null);
    setShowHistory(false);
  }

  async function send(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setError(null);
    setBusy(true);

    const userMsg: Draft = { id: `u-${Date.now()}`, role: "user", content: q, citations: [], grounded: true };
    const draftId = `a-${Date.now()}`;
    setMessages((m) => [...m, userMsg, { id: draftId, role: "assistant", content: "", citations: [], grounded: true, pending: true }]);

    const controller = new AbortController();
    abort.current = controller;
    try {
      let retrieved: Citation[] = [];
      for await (const ev of ask(q, { conversationId: conversationId ?? undefined, documentIds: scopeIds.length ? scopeIds : undefined }, controller.signal)) {
        if (ev.type === "sources") {
          retrieved = ev.citations;
        } else if (ev.type === "token") {
          setMessages((m) => m.map((x) => (x.id === draftId ? { ...x, content: x.content + ev.text, citations: retrieved } : x)));
        } else if (ev.type === "done") {
          setMessages((m) => m.map((x) => (x.id === draftId ? { ...ev.message, pending: false } : x)));
          if (!conversationId) {
            setConversationId(ev.conversationId);
            api.conversations().then(setConversations).catch(() => {});
          }
        } else if (ev.type === "error") {
          throw new Error(ev.message);
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setError((e as Error).message || "Something went wrong");
        setMessages((m) => m.filter((x) => x.id !== draftId || x.content));
      }
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  const scopeLabel =
    scopeIds.length === 0
      ? `all ${readyDocs.length} ready document${readyDocs.length === 1 ? "" : "s"}`
      : `${scopeIds.length} selected document${scopeIds.length === 1 ? "" : "s"}`;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2 text-sm">
        <div className="flex items-center gap-2">
          <button onClick={() => setShowHistory((s) => !s)} className="rounded border border-[var(--border)] px-2 py-1 text-xs hover:border-[var(--accent)]">
            History
          </button>
          <button onClick={newConversation} className="rounded border border-[var(--border)] px-2 py-1 text-xs hover:border-[var(--accent)]">
            New chat
          </button>
        </div>
        <span className="text-xs text-[var(--muted)]">Asking across {scopeLabel}</span>
      </div>

      {showHistory && (
        <div className="max-h-48 overflow-y-auto border-b border-[var(--border)] bg-[var(--panel)] text-sm">
          {conversations.length === 0 && <p className="px-4 py-2 text-[var(--muted)]">No past conversations.</p>}
          {conversations.map((c) => (
            <div key={c.id} className="flex items-center justify-between px-4 py-1.5 hover:bg-[var(--bg)]">
              <button className="min-w-0 flex-1 truncate text-left" onClick={() => openConversation(c.id)}>{c.title}</button>
              <button
                className="ml-2 text-xs text-[var(--muted)] hover:text-red-400"
                onClick={async () => {
                  await api.deleteConversation(c.id).catch(() => {});
                  setConversations((l) => l.filter((x) => x.id !== c.id));
                  if (conversationId === c.id) newConversation();
                }}
              >
                delete
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="mx-auto mt-10 max-w-md text-center text-sm text-[var(--muted)]">
            {readyDocs.length === 0 ? (
              <p>Upload a document on the left, then ask it anything. Every answer shows exactly which passage it came from.</p>
            ) : (
              <>
                <p>Ask anything about your documents. Answers only use what's in them; if it isn't there, you'll be told.</p>
                <div className="mt-4 flex flex-col gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => send(s)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-left hover:border-[var(--accent)]">
                      {s}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} streaming={m.pending} onCite={onCite} activeCitation={activeCitation} />
        ))}
        <div ref={bottom} />
      </div>

      {error && <p className="px-4 pb-1 text-sm text-red-400">{error}</p>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="border-t border-[var(--border)] p-3"
      >
        <div className="flex items-end gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2 focus-within:border-[var(--accent)]">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder={readyDocs.length === 0 ? "Upload a document first…" : "Ask a question about your documents…"}
            disabled={readyDocs.length === 0}
            className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 outline-none placeholder:text-[var(--muted)]"
          />
          {busy ? (
            <button type="button" onClick={() => abort.current?.abort()} className="rounded-md border border-[var(--border)] px-3 py-1.5 text-sm">
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() || readyDocs.length === 0} className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50">
              Ask
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
