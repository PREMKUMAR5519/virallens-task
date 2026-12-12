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
  const byN = new Map(message.citations.map((c) => [c.n, c]));

  if (message.role === "user") {
    return (
      <div className="mb-6 ml-auto w-fit max-w-[85%] rounded-[20px] bg-[#f1f1f1] px-5 py-3">
        <p className="whitespace-pre-wrap text-[15px] leading-[1.8]" style={{ overflowWrap: "anywhere" }}>{message.content}</p>
      </div>
    );
  }

  return (
    <div className="mb-7 px-2">
      <span className="text-[11px] font-semibold text-[#888]">DocChat</span>
      <div className="prose-chat mt-1">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => {
              const m = /^#cite-(\d+)$/.exec(href ?? "");
              if (!m) return <a href={href}>{children}</a>;
              const n = Number(m[1]);
              const c = byN.get(n);
              if (!c) return <sup className="text-[var(--faint)]">[{n}]</sup>;
              return (
                <button
                  type="button"
                  onClick={() => onCite(c)}
                  title={`${c.documentTitle}${c.page ? `, page ${c.page}` : ""}`}
                  className={`cite ${activeCitation === c.chunkId ? "active" : ""}`}
                >
                  {n}
                </button>
              );
            },
            table: ({ children }) => (
              <div className="my-2 overflow-x-auto">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {linkify(message.content)}
        </ReactMarkdown>
        {streaming && <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-[#bbb] align-middle" />}
      </div>
      {!streaming && !message.grounded && (
        <p className="mt-2 text-[12px]" style={{ color: "var(--amber)" }}>This reply cites no source. Treat it as unverified.</p>
      )}
      {!streaming && message.citations.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {message.citations.map((c) => (
            <button key={c.chunkId} type="button" onClick={() => onCite(c)} className={`pill ${activeCitation === c.chunkId ? "active" : ""}`}>
              [{c.n}] {c.documentTitle}
              {c.page ? ` · p.${c.page}` : ""}
              {c.kind === "TABLE" ? " · table" : c.kind === "OVERVIEW" ? " · overview" : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
