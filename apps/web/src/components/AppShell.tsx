"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Citation, DocumentDto, UserDto } from "@docchat/shared";
import { api, ApiError } from "@/lib/api";
import { DocumentList } from "./DocumentList";
import { Chat } from "./Chat";
import { SourcePanel } from "./SourcePanel";

export function AppShell() {
  const router = useRouter();
  const [user, setUser] = useState<UserDto | null>(null);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [citation, setCitation] = useState<Citation | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDocuments(await api.documents());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) router.replace("/login");
    }
  }, [router]);

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setUser(u);
        void refresh();
      })
      .catch(() => router.replace("/login"));
  }, [refresh, router]);

  // While anything is indexing, poll so status and summary appear without a reload.
  useEffect(() => {
    if (!documents.some((d) => d.status === "PROCESSING")) return;
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [documents, refresh]);

  // Drop selections for documents that no longer exist.
  useEffect(() => {
    setSelected((s) => {
      const ids = new Set(documents.map((d) => d.id));
      const next = new Set([...s].filter((id) => ids.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [documents]);

  if (!user) return <div className="flex h-screen items-center justify-center text-[var(--muted)]">Loading…</div>;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
        <div className="flex items-baseline gap-3">
          <span className="font-semibold">DocChat</span>
          <span className="text-xs text-[var(--muted)]">Answers from your documents, with receipts.</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-[var(--muted)]">{user.email}</span>
          <button
            onClick={async () => {
              await api.logout();
              router.replace("/login");
            }}
            className="rounded border border-[var(--border)] px-2 py-1 text-xs hover:border-[var(--accent)]"
          >
            Sign out
          </button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <section className="w-80 shrink-0 border-r border-[var(--border)]">
          <DocumentList
            documents={documents}
            selected={selected}
            onToggle={(id) =>
              setSelected((s) => {
                const n = new Set(s);
                if (n.has(id)) n.delete(id);
                else n.add(id);
                return n;
              })
            }
            onChanged={refresh}
          />
        </section>
        <section className="min-w-0 flex-1">
          <Chat documents={documents} scopeIds={[...selected]} onCite={setCitation} activeCitation={citation?.chunkId} />
        </section>
        {citation && (
          <section className="w-96 shrink-0">
            <SourcePanel citation={citation} onClose={() => setCitation(null)} />
          </section>
        )}
      </div>
    </div>
  );
}
