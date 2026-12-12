"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation, MessageDto } from "@docchat/shared";

interface Props {
  message: Pick<MessageDto, "role" | "content" | "citations" | "grounded">;
  streaming?: boolean;
  onCite: (c: Citation) => void;
  activeCitation?: string;
}

/** Turn "[2]" markers into links so react-markdown gives us a hook to render chips. */
function linkify(text: string): string {
  return text.replace(/\[(\d{1,2})\](?!\()/g, "[$1](#cite-$1)");
}

export function MessageBubble({ message, streaming, onCite, activeCitation }: Props) {
  const isUser = message.role === "user";
  const byN = new Map(message.citations.map((c) => [c.n, c]));

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
          isUser ? "bg-[var(--accent)] text-black" : "border border-[var(--border)] bg-[var(--panel)]"
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{message.content}</p>
        ) : (
          <div className="prose-chat">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }) => {
                  const m = /^#cite-(\d+)$/.exec(href ?? "");
                  if (!m) return <a href={href}>{children}</a>;
                  const n = Number(m[1]);
                  const c = byN.get(n);
                  if (!c) return <sup className="text-[var(--muted)]">[{n}]</sup>;
                  const active = activeCitation === c.chunkId;
                  return (
                    <button
                      type="button"
                      onClick={() => onCite(c)}
                      title={`${c.documentTitle}${c.page ? `, page ${c.page}` : ""}`}
                      className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 align-baseline text-xs font-semibold ${
                        active ? "bg-[var(--accent)] text-black" : "bg-[var(--accent)]/20 text-[var(--accent)] hover:bg-[var(--accent)]/35"
                      }`}
                    >
                      {n}
                    </button>
                  );
                },
                table: ({ children }) => (
                  <div className="my-2 overflow-x-auto">
                    <table className="text-sm">{children}</table>
                  </div>
                ),
              }}
            >
              {linkify(message.content)}
            </ReactMarkdown>
            {streaming && <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-[var(--muted)] align-middle" />}
            {!streaming && !message.grounded && (
              <p className="mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200">
                This reply cites no source. Treat it as unverified.
              </p>
            )}
            {!streaming && message.citations.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-2">
                {message.citations.map((c) => (
                  <button
                    key={c.chunkId}
                    type="button"
                    onClick={() => onCite(c)}
                    className={`rounded-full border px-2 py-0.5 text-xs ${
                      activeCitation === c.chunkId ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)] hover:border-[var(--accent)]"
                    }`}
                  >
                    [{c.n}] {c.documentTitle}{c.page ? ` · p.${c.page}` : ""}{c.kind === "TABLE" ? " · table" : c.kind === "OVERVIEW" ? " · overview" : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
