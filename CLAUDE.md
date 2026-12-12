# DocChat — working agreement for AI assistants

Take-home for ViralLens: "Chat With Your Documents" (RAG). TypeScript monorepo:
`apps/web` (Next.js + Tailwind), `apps/api` (Express), `packages/shared` (types).
Postgres + pgvector. Gemini for chat + embeddings.

## Non-negotiables (from the brief's user quotes)
1. **Grounded or silent.** Every answer cites chunks it actually used. If retrieval
   finds nothing relevant, say so — never improvise. A wrong answer is worse than none.
2. **Hard tenant isolation.** Every chunk/document query filters by `userId` in SQL,
   not just in the UI. Never trust an id from the client without checking ownership.
3. **Versions replace.** Re-uploading a document creates a new version and the old
   version's chunks are deleted the moment the new one is ready. Retrieval only ever
   sees the active version.
4. **Delete means delete.** Deleting a document removes the DB rows, embeddings and
   the file on disk. No soft-delete.
5. **Tables survive.** PDF parsing reconstructs tables; a table is never split across chunks.
6. **Unknown documents get a summary** on upload so the user learns what's in them.

## Conventions
- Strict TS. No `any` unless commented why.
- Zod-validate every request body/param at the route boundary.
- Secrets only via env; `.env` is gitignored, `.env.example` documents every key.
- Prefer small, named functions over clever ones. Comment *why*, not *what*.
- Commit after each working milestone with a message that says what and why.

## Things the AI got wrong (keep updating)
See `docs/AI_NOTES.md`.
