import type { ChatEvent, ConversationDto, DocumentDto, MessageDto, UserDto } from "@docchat/shared";

// All calls go to the same origin; next.config.ts proxies /api/* to Express,
// so the httpOnly session cookie rides along without any CORS configuration.

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, credentials: "same-origin" });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? res.statusText);
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  me: () => request<UserDto>("/api/auth/me"),
  signup: (email: string, password: string) => request<UserDto>("/api/auth/signup", json({ email, password })),
  login: (email: string, password: string) => request<UserDto>("/api/auth/login", json({ email, password })),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),

  documents: () => request<DocumentDto[]>("/api/documents"),
  document: (id: string) => request<DocumentDto>(`/api/documents/${id}`),
  upload: (file: File, replaceId?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    const q = replaceId ? `?replace=${encodeURIComponent(replaceId)}` : "";
    return request<DocumentDto>(`/api/documents${q}`, { method: "POST", body: fd });
  },
  deleteDocument: (id: string) => request<void>(`/api/documents/${id}`, { method: "DELETE" }),

  conversations: () => request<ConversationDto[]>("/api/chat/conversations"),
  conversation: (id: string) => request<ConversationDto & { messages: MessageDto[] }>(`/api/chat/conversations/${id}`),
  deleteConversation: (id: string) => request<void>(`/api/chat/conversations/${id}`, { method: "DELETE" }),
};

/** POST /api/chat streams server-sent events; yield each parsed event. */
export async function* ask(
  question: string,
  opts: { conversationId?: string; documentIds?: string[] },
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const res = await fetch("/api/chat", {
    ...json({ question, ...opts }),
    credentials: "same-origin",
    signal,
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? "Chat request failed");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (line) yield JSON.parse(line.slice(6)) as ChatEvent;
    }
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
