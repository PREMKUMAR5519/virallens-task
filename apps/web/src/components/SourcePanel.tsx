"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Citation } from "@docchat/shared";

export function SourcePanel({ citation, onClose }: { citation: Citation; onClose: () => void }) {
  return (
    <aside className="flex h-full w-full flex-col border-l border-[var(--line)] bg-white">
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-6">
        <div className="min-w-0">
          <div className="text-[10px] tracking-[1.3px] text-[var(--faint)]">SOURCE [{citation.n}]</div>
          <div className="mt-1 truncate text-[14px] font-semibold" title={citation.documentTitle}>{citation.documentTitle}</div>
          <div className="text-[12px] text-[var(--muted)]">
            {citation.page ? `Page ${citation.page} · ` : ""}
            {citation.kind === "TABLE" ? "Table · " : citation.kind === "OVERVIEW" ? "Document overview · " : ""}
            {citation.kind === "OVERVIEW" ? "always included" : `match ${Math.round(citation.score * 100)}%`}
          </div>
        </div>
        <button onClick={onClose} className="text-[18px] leading-none text-[var(--faint)] hover:text-[var(--ink)]" aria-label="Close source">✕</button>
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto px-5 pb-6">
        <p className="mb-3 text-[11px] text-[var(--faint)]">
          {citation.kind === "OVERVIEW"
            ? "Document-level facts gathered at upload: counts come from parsing, the summary from the model."
            : "This is the exact passage the answer was generated from."}
        </p>
        <div className="prose-chat rounded-[14px] border border-[var(--line)] p-4" style={{ fontSize: 13, lineHeight: 1.7 }}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              table: ({ children }) => (
                <div className="my-2 overflow-x-auto">
                  <table>{children}</table>
                </div>
              ),
            }}
          >
            {citation.excerpt}
          </ReactMarkdown>
        </div>
      </div>
    </aside>
  );
}
