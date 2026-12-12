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

/** Sidebar section: the user's documents, upload, and per-document actions. */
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
      if (replaceTarget) await api.upload(files[0], replaceTarget);
      else for (const f of Array.from(files)) await api.upload(f);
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
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between px-3 pb-1 pt-4">
        <span className="text-[10px] tracking-[1.3px] text-[var(--faint)]">DOCUMENTS</span>
        <button onClick={() => pickFile()} disabled={uploading} className="text-[12px] text-[#555] hover:text-[#222] disabled:opacity-60">
          {uploading ? "Uploading…" : "+ Upload"}
        </button>
        <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => handleFiles(e.target.files)} />
      </div>
      {error && <p className="px-3 py-1 text-[12px] text-[var(--red)]">{error}</p>}

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {documents.length === 0 && (
          <p className="px-3 py-2 text-[12px] leading-relaxed text-[var(--faint)]">
            No documents yet. Upload a PDF, Word, text, Markdown or CSV file.
          </p>
        )}
        {documents.map((d) => {
          const isOpen = expanded === d.id;
          return (
            <div key={d.id} className={`rounded-lg ${isOpen ? "bg-[var(--hover)]" : ""}`}>
              <div className={`rail-item ${isOpen ? "active" : ""}`} style={{ paddingTop: 7, paddingBottom: 7 }}>
                <input
                  type="checkbox"
                  aria-label={`Include ${d.title} in questions`}
                  checked={selected.has(d.id)}
                  disabled={d.status !== "READY"}
                  onChange={() => onToggle(d.id)}
                  className="accent-[#242424]"
                />
                <button className="min-w-0 flex-1 text-left" onClick={() => setExpanded(isOpen ? null : d.id)}>
                  <div className="truncate text-[13px]" title={d.filename}>{d.title}</div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--faint)]">
                    <Status doc={d} />
                    <span>{formatBytes(d.sizeBytes)}</span>
                    {d.pageCount ? <span>{d.pageCount} pp</span> : null}
                    {d.version > 1 && <span>v{d.version}</span>}
                  </div>
                </button>
              </div>
              {isOpen && (
                <div className="space-y-3 px-3 pb-3 pt-1 text-[12px]">
                  {d.error && <p className="text-[var(--red)]">{d.error}</p>}
                  {d.summary ? (
                    <p className="leading-relaxed text-[#444]">{d.summary}</p>
                  ) : d.status === "PROCESSING" ? (
                    <p className="text-[var(--faint)]">Reading and indexing… the summary appears when it&apos;s done.</p>
                  ) : null}
                  <div className="flex gap-2">
                    <button onClick={() => pickFile(d.id)} className="pill">Upload new version</button>
                    <button onClick={() => remove(d)} className="pill" style={{ color: "var(--red)" }}>Delete</button>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--faint)]">
                    {d.chunkCount} passages{d.tableRows ? `, ${d.tableRows} table rows` : ""}. A new version replaces this one everywhere.
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Status({ doc }: { doc: DocumentDto }) {
  if (doc.status === "PROCESSING") return <span style={{ color: "var(--amber)" }}>● indexing</span>;
  if (doc.status === "FAILED") return <span style={{ color: "var(--red)" }}>● failed</span>;
  if (doc.error) return <span style={{ color: "var(--amber)" }} title={doc.error}>● ready, re-upload failed</span>;
  return <span style={{ color: "var(--green)" }}>● ready</span>;
}
