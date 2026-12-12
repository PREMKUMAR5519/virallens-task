"use client";

import { useRef, useState } from "react";
import type { DocumentDto } from "@docchat/shared";
import { api, ApiError, formatBytes } from "@/lib/api";

interface Props {
  documents: DocumentDto[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onChanged: () => void;
}

const ACCEPT = ".pdf,.docx,.txt,.md,.csv";

export function DocumentList({ documents, selected, onToggle, onChanged }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      if (replaceTarget) {
        await api.upload(files[0], replaceTarget);
      } else {
        for (const f of Array.from(files)) await api.upload(f);
      }
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      setReplaceTarget(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  function pickFile(replaceId?: string) {
    setReplaceTarget(replaceId ?? null);
    if (fileInput.current) {
      fileInput.current.multiple = !replaceId;
      fileInput.current.click();
    }
  }

  async function remove(doc: DocumentDto) {
    if (!window.confirm(`Delete "${doc.title}"? This removes the file, its text and its embeddings permanently.`)) return;
    try {
      await api.deleteDocument(doc.id);
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Delete failed");
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">Documents</h2>
        <button
          onClick={() => pickFile()}
          disabled={uploading}
          className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-black disabled:opacity-60"
        >
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => handleFiles(e.target.files)} />
      </div>

      {error && <p className="px-4 py-2 text-sm text-red-400">{error}</p>}

      <div className="flex-1 overflow-y-auto">
        {documents.length === 0 && (
          <div className="p-6 text-sm text-[var(--muted)]">
            <p>No documents yet.</p>
            <p className="mt-2">Upload a PDF, Word file, text, Markdown or CSV. Each one is parsed, summarised and indexed privately for your account.</p>
          </div>
        )}
        <ul className="divide-y divide-[var(--border)]">
          {documents.map((d) => {
            const isOpen = expanded === d.id;
            const checked = selected.has(d.id);
            return (
              <li key={d.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Include ${d.title} in questions`}
                    checked={checked}
                    disabled={d.status !== "READY"}
                    onChange={() => onToggle(d.id)}
                    className="mt-1 accent-[var(--accent)]"
                  />
                  <button className="min-w-0 flex-1 text-left" onClick={() => setExpanded(isOpen ? null : d.id)}>
                    <div className="truncate text-sm font-medium" title={d.filename}>{d.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted)]">
                      <StatusBadge doc={d} />
                      <span>{formatBytes(d.sizeBytes)}</span>
                      {d.pageCount ? <span>{d.pageCount} pages</span> : null}
                      {d.version > 1 && <span>v{d.version}</span>}
                    </div>
                  </button>
                </div>
                {isOpen && (
                  <div className="mt-3 ml-7 space-y-3 text-sm">
                    {d.error && <p className="text-red-400">{d.error}</p>}
                    {d.summary ? (
                      <p className="text-[var(--text)]/90 leading-relaxed">{d.summary}</p>
                    ) : d.status === "PROCESSING" ? (
                      <p className="text-[var(--muted)]">Reading and indexing… the summary appears when it's done.</p>
                    ) : null}
                    <div className="flex gap-2 text-xs">
                      <button onClick={() => pickFile(d.id)} className="rounded border border-[var(--border)] px-2 py-1 hover:border-[var(--accent)]">
                        Upload new version
                      </button>
                      <button onClick={() => remove(d)} className="rounded border border-[var(--border)] px-2 py-1 text-red-300 hover:border-red-400">
                        Delete
                      </button>
                    </div>
                    <p className="text-xs text-[var(--muted)]">
                      {d.chunkCount} indexed passages. Uploading a new version replaces the old one everywhere; answers never come from a superseded file.
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function StatusBadge({ doc }: { doc: DocumentDto }) {
  if (doc.status === "PROCESSING") return <span className="text-amber-300">● indexing</span>;
  if (doc.status === "FAILED") return <span className="text-red-400">● failed</span>;
  if (doc.error) return <span className="text-amber-300" title={doc.error}>● ready (last re-upload failed)</span>;
  return <span className="text-emerald-400">● ready</span>;
}
