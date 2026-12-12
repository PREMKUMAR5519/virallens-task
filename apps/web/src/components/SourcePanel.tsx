"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation } from "@docchat/shared";

export function SourcePanel({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  return (
    <aside className="flex h-full w-full flex-col border-l border-[var(--border)] bg-[var(--panel)]">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div className="min-w-0">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">Source [{citation.n}]</div>
          <div className="truncate text-sm font-medium" title={citation.documentTitle}>{citation.documentTitle}</div>
          <div className="text-xs text-[var(--muted)]">
            {citation.page ? `Page ${citation.page} · ` : ""}
            {citation.kind === "TABLE" ? "Table · " : citation.kind === "OVERVIEW" ? "Document overview · " : ""}
            {citation.kind === "OVERVIEW" ? "always included" : `match ${Math.round(citation.score * 100)}%`}
          </div>
        </div>
        <button onClick={onClose} className="text-[var(--muted)] hover:text-[var(--text)]" aria-label="Close source">✕</button>
      </div>
      <div className="prose-chat flex-1 overflow-y-auto px-4 py-3 text-sm leading-relaxed">
        <p className="mb-2 text-xs text-[var(--muted)]">
          {citation.kind === "OVERVIEW"
            ? "Document-level facts gathered at upload: counts come from parsing, the summary from the model."
            : "This is the exact passage the answer was generated from."}
        </p>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            table: ({ children }) => (
              <div className="my-2 overflow-x-auto">
                <table className="text-xs">{children}</table>
              </div>
            ),
          }}
        >
          {citation.excerpt}
        </ReactMarkdown>
      </div>
    </aside>
  );
}
