// Types shared between the Express API and the Next.js UI.

export type DocumentStatus = "PROCESSING" | "READY" | "FAILED";
export type ChunkKind = "TEXT" | "TABLE" | "OVERVIEW";

export interface UserDto {
  id: string;
  email: string;
}

export interface DocumentDto {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  summary: string | null;
  version: number;
  pageCount: number | null;
  chunkCount: number;
  tableRows: number;
  createdAt: string;
  updatedAt: string;
}

export interface Citation {
  /** 1-based marker as it appears in the answer text, e.g. [2] */
  n: number;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  page: number | null;
  kind: ChunkKind;
  /** The exact retrieved text the model was shown. */
  excerpt: string;
  score: number;
}

export interface MessageDto {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  /** false when the assistant answered without citing any source (shown as a warning) */
  grounded: boolean;
  createdAt: string;
}

export interface ConversationDto {
  id: string;
  title: string;
  createdAt: string;
}

/** Server-sent events emitted by POST /api/chat */
export type ChatEvent =
  | { type: "sources"; citations: Citation[] }
  | { type: "token"; text: string }
  | { type: "done"; message: MessageDto; conversationId: string }
  | { type: "error"; message: string };

export const NOT_FOUND_ANSWER =
  "I couldn't find anything in your documents that answers this.";
