"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Citation, ConversationDto, DocumentDto, UserDto } from "@docchat/shared";
import { api, ApiError } from "@/lib/api";
import { DocumentList } from "./DocumentList";
import { Chat, type ChatHandle } from "./Chat";
import { SourcePanel } from "./SourcePanel";
import { useUploader } from "@/lib/useUploader";

export function AppShell() {
  const router = useRouter();
  const chat = useRef<ChatHandle>(null);
  const [user, setUser] = useState<UserDto | null>(null);
  const [documents, setDocuments] = useState<DocumentDto[]>([]);
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [activeConversation, setActiveConversation] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [citation, setCitation] = useState<Citation | null>(null);
  const [railOpen, setRailOpen] = useState(true);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const refresh = useCallback(async () => {
    try {
      setDocuments(await api.documents());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) router.replace("/login");
    }
  }, [router]);

  const uploader = useUploader(refresh);

  const refreshConversations = useCallback(() => {
    api.conversations().then(setConversations).catch(() => {});
  }, []);

  useEffect(() => {
    api
      .me()
      .then((u) => {
        setUser(u);
        void refresh();
        refreshConversations();
      })
      .catch(() => router.replace("/login"));
  }, [refresh, refreshConversations, router]);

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

  if (!user)
    return (
      <div className="flex h-screen items-center justify-center" role="status" aria-label="Loading">
        <span className="spinner" />
      </div>
    );

  // Window-level drag-and-drop: dropping a file anywhere uploads it. Depth counter avoids
  // flicker as the cursor crosses child elements.
  const dragProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes("Files")) e.preventDefault();
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (!railOpen) setRailOpen(true);
      void uploader.upload(e.dataTransfer.files);
    },
  };

  return (
    <div className="relative flex h-screen" {...dragProps}>
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-white/80">
          <div className="rounded-[20px] border-2 border-dashed border-[#242424] px-10 py-8 text-center">
            <div className="text-[18px] font-semibold">Drop to upload</div>
            <div className="mt-1 text-[12px] text-[var(--muted)]">PDF, DOCX, TXT, MD or CSV · indexed privately for your account</div>
          </div>
        </div>
      )}
      {railOpen && (
        <aside className="flex w-[260px] shrink-0 flex-col border-r border-[#f0f0f0] bg-[var(--rail)] px-[14px] pb-4 pt-[22px]" aria-label="Workspace">
          <div className="flex items-center justify-between px-[10px] pb-[18px] text-[14px] font-semibold">
            <span>Dogear</span>
            <button onClick={() => setRailOpen(false)} aria-label="Collapse sidebar" className="px-2 text-[19px] text-[var(--muted)]">☰</button>
          </div>
          <button
            onClick={() => {
              chat.current?.reset();
              setCitation(null);
            }}
            className="rail-item mb-4"
            style={{ padding: "10px 12px", fontSize: 14 }}
          >
            <span className="text-[22px] leading-none">+</span> New chat
          </button>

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
            uploader={uploader}
          />

          <div className="mt-4 flex min-h-0 flex-col">
            <span className="px-3 pb-1 text-[10px] tracking-[1.3px] text-[var(--faint)]">RECENT CHATS</span>
            <div className="scrollbar-thin max-h-[30vh] overflow-y-auto">
              {conversations.length === 0 && <p className="px-3 py-1 text-[12px] text-[var(--faint)]">Nothing yet.</p>}
              {conversations.map((c) => (
                <div
                  key={c.id}
                  className={`rail-item rail-card group ${activeConversation === c.id ? "active" : ""}`}
                  style={{ padding: "7px 12px" }}
                >
                  <button
                    className="min-w-0 flex-1 truncate text-left"
                    onClick={() => {
                      chat.current?.open(c.id);
                      setCitation(null);
                    }}
                  >
                    {c.title}
                  </button>
                  <button
                    className="text-[11px] text-[var(--faint)] opacity-0 hover:text-[var(--red)] group-hover:opacity-100"
                    aria-label="Delete conversation"
                    onClick={async () => {
                      await api.deleteConversation(c.id).catch(() => {});
                      setConversations((l) => l.filter((x) => x.id !== c.id));
                      if (activeConversation === c.id) chat.current?.reset();
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-auto grid gap-[3px] pt-4">
            <span className="truncate px-3 text-[12px] text-[#666]" title={user.email}>{user.email}</span>
            <button
              onClick={async () => {
                await api.logout();
                router.replace("/login");
              }}
              className="rail-item"
            >
              ↪ <span>Sign out</span>
            </button>
          </div>
        </aside>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[76px] shrink-0 items-center gap-3 px-9 text-[16px] text-[#626262]">
          {!railOpen && (
            <button onClick={() => setRailOpen(true)} aria-label="Open sidebar" className="px-1 text-[19px] text-[var(--muted)]">☰</button>
          )}
          <span>Document assistant</span>
          <span className="ml-auto text-[11px] text-[var(--muted)]">
            {documents.filter((d) => d.status === "READY").length} indexed · answers cite their source
          </span>
        </header>
        <div className="min-h-0 flex-1">
          <Chat
            ref={chat}
            documents={documents}
            scopeIds={[...selected]}
            onCite={setCitation}
            activeCitation={citation?.chunkId}
            onConversationChange={(id) => {
              setActiveConversation(id);
              if (id) refreshConversations();
            }}
          />
        </div>
      </main>

      {citation && (
        <section className="w-[380px] shrink-0">
          <SourcePanel citation={citation} onClose={() => setCitation(null)} />
        </section>
      )}
    </div>
  );
}
