"use client";

import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import type { Citation, DocumentDto, MessageDto } from "@docchat/shared";
import { api, ApiError, ask } from "@/lib/api";
import { MessageBubble } from "./MessageBubble";

interface Props {
  documents: DocumentDto[];
  scopeIds: string[];
  onCite: (c: Citation) => void;
  activeCitation?: string;
  onConversationChange: (id: string | null) => void;
}

export interface ChatHandle {
  open: (id: string) => Promise<void>;
  reset: () => void;
}

type Draft = Pick<MessageDto, "role" | "content" | "citations" | "grounded"> & { id: string; pending?: boolean };

const SUGGESTIONS = [
  "What are these documents about?",
  "What dates or deadlines are mentioned?",
  "List every amount of money mentioned",
  "Who are the people or parties named?",
];

/** The chat space: welcome state with prompt chips, then the message stream, with the pill composer. */
export const Chat = forwardRef<ChatHandle, Props>(function Chat({ documents, scopeIds, onCite, activeCitation, onConversationChange }, ref) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Draft[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const abort = useRef<AbortController | null>(null);

  const readyDocs = documents.filter((d) => d.status === "READY");
  const hasMessages = messages.length > 0;

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useImperativeHandle(ref, () => ({
    async open(id: string) {
      try {
        const c = await api.conversation(id);
        setConversationId(c.id);
        onConversationChange(c.id);
        setMessages(c.messages.map((m) => ({ ...m })));
        setError(null);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Could not load conversation");
      }
    },
    reset() {
      abort.current?.abort();
      setConversationId(null);
      onConversationChange(null);
      setMessages([]);
      setError(null);
      textarea.current?.focus();
    },
  }));

  async function send(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setError(null);
    setBusy(true);
    if (textarea.current) textarea.current.style.height = "";

    const userMsg: Draft = { id: `u-${Date.now()}`, role: "user", content: q, citations: [], grounded: true };
    const draftId = `a-${Date.now()}`;
    setMessages((m) => [...m, userMsg, { id: draftId, role: "assistant", content: "", citations: [], grounded: true, pending: true }]);

    const controller = new AbortController();
    abort.current = controller;
    try {
      let retrieved: Citation[] = [];
      for await (const ev of ask(q, { conversationId: conversationId ?? undefined, documentIds: scopeIds.length ? scopeIds : undefined }, controller.signal)) {
        if (ev.type === "sources") retrieved = ev.citations;
        else if (ev.type === "token") setMessages((m) => m.map((x) => (x.id === draftId ? { ...x, content: x.content + ev.text, citations: retrieved } : x)));
        else if (ev.type === "done") {
          setMessages((m) => m.map((x) => (x.id === draftId ? { ...ev.message, pending: false } : x)));
          if (!conversationId) {
            setConversationId(ev.conversationId);
            onConversationChange(ev.conversationId);
          }
        } else if (ev.type === "error") throw new Error(ev.message);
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

  function autosize(el: HTMLTextAreaElement) {
    el.style.height = "";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }

  const composer = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send(input);
      }}
      className="composer relative shrink-0 rounded-[26px] border border-[#e7e7e7] bg-[var(--panel)] p-[7px] focus-within:border-[#bdbdbd]"
      style={{ boxShadow: "0 2px 7px #00000003" }}
    >
      <textarea
        ref={textarea}
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          autosize(e.target);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send(input);
          }
        }}
        rows={2}
        maxLength={4000}
        placeholder={readyDocs.length === 0 ? "Upload a document first…" : "Ask anything about your documents"}
        disabled={readyDocs.length === 0}
        className="block w-full resize-none bg-transparent px-[15px] pb-[5px] pt-[14px] text-[15px] leading-[1.6] text-[#333] outline-none placeholder:text-[#929292]"
        style={{ minHeight: hasMessages ? 56 : 77, maxHeight: 200 }}
      />
      <div className="flex items-center justify-between px-2 py-1.5">
        <span className="text-[11px] text-[var(--muted)]">
          {scopeIds.length === 0
            ? `All ${readyDocs.length} document${readyDocs.length === 1 ? "" : "s"}`
            : `${scopeIds.length} selected document${scopeIds.length === 1 ? "" : "s"}`}
        </span>
        {busy ? (
          <button
            type="button"
            onClick={() => abort.current?.abort()}
            aria-label="Stop generating"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-white"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <rect x="1" y="1" width="10" height="10" rx="2" fill="currentColor" />
            </svg>
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send message"
            disabled={!input.trim() || readyDocs.length === 0}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-white disabled:opacity-30"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5" />
              <path d="M5 12l7-7 7 7" />
            </svg>
          </button>
        )}
      </div>
    </form>
  );

  if (!hasMessages) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-[780px] items-center px-4 pb-[12vh]">
        <div className="w-full">
          <div className="mb-8 text-center">
            <h1 className="mb-2 text-[30px] font-[550] tracking-[-0.9px]">What do you want to know?</h1>
            <p className="text-[13px] text-[#888]">
              {readyDocs.length === 0
                ? "Upload a document in the sidebar, then ask it anything. Every answer shows the passage it came from."
                : "Answers come only from your documents, with a citation for every claim. If it isn't in there, you'll be told."}
            </p>
          </div>
          {readyDocs.length > 0 && (
            <div className="mb-[22px] flex flex-wrap justify-center gap-[9px]">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="pill" style={{ padding: "9px 15px" }} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          {composer}
          {error && <p className="mt-3 text-center text-[12px] text-[var(--red)]">{error}</p>}
          <p className="mt-[15px] text-center text-[11px] text-[var(--faint)]">Grounded in your files. Check the sources before you act on an answer.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-[780px] flex-col px-4 pt-3">
      <div className="scrollbar-thin mb-5 min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} streaming={m.pending} onCite={onCite} activeCitation={activeCitation} />
        ))}
        <div ref={bottom} />
      </div>
      {error && <p className="mb-2 text-[12px] text-[var(--red)]">{error}</p>}
      {composer}
      <p className="my-[12px] text-center text-[11px] text-[var(--faint)]">Grounded in your files. Check the sources before you act on an answer.</p>
    </div>
  );
});
