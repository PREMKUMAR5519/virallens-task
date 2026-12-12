"use client";

import { useRef, useState } from "react";
import type { DocumentDto } from "@docchat/shared";
import { api, ApiError, formatBytes } from "@/lib/api";
import { ACCEPT, useUploader } from "@/lib/useUploader";

interface Props {
  documents: DocumentDto[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onChanged: () => void;
  uploader: ReturnType<typeof useUploader>;
}

/** Sidebar section: drop zone, the user's documents, and per-document actions. */
export function DocumentList({ documents, selected, onToggle, onChanged, uploader }: Props) {
  const { upload, uploading, error } = uploader;
  const [actionError, setActionError] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function pickFile(replaceId?: string) {
    setReplaceTarget(replaceId ?? null);
    if (fileInput.current) {
      fileInput.current.multiple = !replaceId;
      fileInput.current.click();
    }
  }

  async function onPicked(files: FileList | null) {
    await upload(files, replaceTarget ?? undefined);
    setReplaceTarget(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function remove(doc: DocumentDto) {
    if (!window.confirm(`Delete "${doc.title}"? This removes the file, its text and its embeddings permanently.`)) return;
    try {
      await api.deleteDocument(doc.id);
      onChanged();
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : "Delete failed");
    }
  }

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between px-3 pb-2 pt-4">
        <span className="text-[10px] tracking-[1.3px] text-[var(--faint)]">DOCUMENTS</span>
        {documents.length > 0 && <span className="text-[11px] text-[var(--faint)]">{documents.length}</span>}
      </div>
      <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => onPicked(e.target.files)} />

      <button
        type="button"
        onClick={() => pickFile()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload(e.dataTransfer.files);
        }}
        disabled={uploading}
        className={`dropzone mx-1 mb-2 flex flex-col items-center gap-1 rounded-[14px] border border-dashed px-3 text-center transition-colors ${
          over ? "border-[#242424] bg-white" : "border-[#d6d6d6] hover:border-[#bdbdbd] hover:bg-white"
        } ${documents.length === 0 ? "py-6" : "py-3"}`}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-[#555]">
          <path d="M12 16V4" />
          <path d="M7 9l5-5 5 5" />
          <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
        </svg>
        <span className="text-[13px] text-[#333]">{uploading ? "Uploading…" : over ? "Drop to upload" : "Drop files here or click to browse"}</span>
        <span className="text-[11px] text-[var(--faint)]">PDF, DOCX, TXT, MD, CSV · up to 25 MB</span>
      </button>

      {(error || actionError) && <p className="px-3 py-1 text-[12px] text-[var(--red)]">{error ?? actionError}</p>}

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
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
