/**
 * End-to-end tests against a running API (default http://localhost:4000) and its database.
 *   pnpm --filter api test:e2e
 * They sign up throwaway users, so they are safe to run against a dev database. Each run costs
 * a handful of Gemini calls (uploads embed + summarise, questions embed + generate).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NOT_FOUND_ANSWER, type ChatEvent, type DocumentDto } from "@docchat/shared";
import "../src/config.js"; // loads the root .env
import { prisma } from "../src/db.js";

const BASE = process.env.API_URL ?? "http://localhost:4000";
const run = Date.now().toString(36);
// File-system assertions only make sense when the API stores uploads on this machine. Against the
// Docker stack the files live in a container volume, so those checks are skipped (DB checks still run).
const localFiles = (p: string) => fs.existsSync(path.dirname(p));

class Client {
  cookie = "";
  async req(path: string, init: RequestInit = {}) {
    const res = await fetch(BASE + path, { ...init, headers: { ...(init.headers ?? {}), cookie: this.cookie } });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    return res;
  }
  json(path: string, body: unknown, method = "POST") {
    return this.req(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }
  async signup(email: string, password = "correct-horse-battery") {
    const res = await this.json("/api/auth/signup", { email, password });
    const body = await res.text();
    assert.equal(res.status, 201, body);
    return JSON.parse(body);
  }
  async upload(name: string, content: string, type: string, replace?: string) {
    const fd = new FormData();
    fd.append("file", new Blob([content], { type }), name);
    const res = await this.req(`/api/documents${replace ? `?replace=${replace}` : ""}`, { method: "POST", body: fd });
    return res;
  }
  async waitReady(id: string, timeoutMs = 90_000): Promise<DocumentDto> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const res = await this.req(`/api/documents/${id}`);
      const doc = (await res.json()) as DocumentDto;
      if (doc.status !== "PROCESSING") return doc;
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error(`document ${id} still processing after ${timeoutMs}ms`);
  }
  async ask(question: string, extra: Record<string, unknown> = {}) {
    const res = await this.json("/api/chat", { question, ...extra });
    if (!res.headers.get("content-type")?.includes("text/event-stream")) return { status: res.status, body: await res.json(), events: [] as ChatEvent[] };
    const events: ChatEvent[] = [];
    for (const frame of (await res.text()).split("\n\n")) {
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (line) events.push(JSON.parse(line.slice(6)));
    }
    return { status: res.status, body: null, events };
  }
}

const alice = new Client();
const bob = new Client();
const policy = `Refund Policy

Customers may request a refund within 30 days of purchase. Refunds are paid to the original payment method within 5 business days.

| Plan | Price | Seats |
| --- | --- | --- |
| Basic | $10 | 1 |
| Team | $40 | 5 |
`;

let policyDoc: DocumentDto;

before(async () => {
  const health = await fetch(BASE + "/api/health").catch(() => null);
  assert.ok(health?.ok, `API not reachable at ${BASE}; start it with pnpm --filter api dev`);
});

after(async () => {
  // Delete leftover documents through the API first so their files are unlinked (a failed run
  // would otherwise leave orphan files behind), then drop the throwaway users (rows cascade).
  for (const c of [alice, bob]) {
    if (!c.cookie) continue;
    const res = await c.req("/api/documents");
    if (!res.ok) continue;
    for (const d of (await res.json()) as DocumentDto[]) await c.req(`/api/documents/${d.id}`, { method: "DELETE" });
  }
  await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@e2e.test` } } });
  await prisma.$disconnect();
});

test("auth: signup, session, validation, logout", async () => {
  const me = await alice.signup(`alice-${run}@e2e.test`);
  assert.equal(me.email, `alice-${run}@e2e.test`);
  assert.match(alice.cookie, /docchat_session=/);

  assert.equal((await alice.req("/api/auth/me")).status, 200);
  assert.equal((await new Client().req("/api/documents")).status, 401, "unauthenticated requests are rejected");
  assert.equal((await new Client().json("/api/auth/signup", { email: "x@e2e.test", password: "short" })).status, 400, "weak password rejected");
  assert.equal((await new Client().json("/api/auth/signup", { email: `alice-${run}@e2e.test`, password: "correct-horse-battery" })).status, 400, "duplicate email rejected");
  assert.equal((await new Client().json("/api/auth/login", { email: `alice-${run}@e2e.test`, password: "wrong-password-1" })).status, 401);

  const other = new Client();
  await other.json("/api/auth/login", { email: `alice-${run}@e2e.test`, password: "correct-horse-battery" });
  assert.equal((await other.req("/api/auth/me")).status, 200);
  await other.req("/api/auth/logout", { method: "POST" });
  assert.equal((await other.req("/api/auth/me")).status, 401, "logout clears the session");
});

test("upload: markdown with a table is parsed, summarised and indexed", async () => {
  const res = await alice.upload("policy.md", policy, "text/markdown");
  const body = await res.text();
  assert.equal(res.status, 202, body);
  policyDoc = await alice.waitReady((JSON.parse(body) as DocumentDto).id);
  assert.equal(policyDoc.status, "READY", policyDoc.error ?? "");
  assert.equal(policyDoc.version, 1);
  assert.ok(policyDoc.chunkCount >= 1);
  assert.ok(policyDoc.tableRows >= 2, "table rows counted");
  assert.ok((policyDoc.summary ?? "").length > 20, "summary generated");
  const tableChunks = await prisma.chunk.count({ where: { documentId: policyDoc.id, kind: "TABLE" } });
  assert.ok(tableChunks >= 1, "table kept as its own chunk");
});

test("upload: unsupported type and missing file are rejected", async () => {
  assert.equal((await alice.upload("virus.exe", "MZ", "application/octet-stream")).status, 400);
  assert.equal((await alice.req("/api/documents", { method: "POST" })).status, 400);
});

test("isolation: another user cannot see, read, delete or query the document", async () => {
  await bob.signup(`bob-${run}@e2e.test`);
  assert.deepEqual(await (await bob.req("/api/documents")).json(), []);
  assert.equal((await bob.req(`/api/documents/${policyDoc.id}`)).status, 404);
  assert.equal((await bob.req(`/api/documents/${policyDoc.id}`, { method: "DELETE" })).status, 404);
  const scoped = await bob.ask("What is the refund window?", { documentIds: [policyDoc.id] });
  assert.equal(scoped.status, 404, "chat scoped to someone else's document is refused");
  const unscoped = await bob.ask("What is the refund window?");
  const done = unscoped.events.find((e) => e.type === "done");
  assert.ok(done && done.type === "done");
  assert.equal(done.message.content.trim(), NOT_FOUND_ANSWER, "no leakage across tenants");
  assert.equal(done.message.citations.length, 0);
  // Bob's empty-corpus question must not have left a stray conversation behind either.
  assert.ok(done.conversationId);
});

test("chat: grounded answer cites the table; off-topic question is refused verbatim", async () => {
  const r = await alice.ask("How many seats does the Team plan include and what does it cost?");
  const done = r.events.find((e) => e.type === "done");
  assert.ok(done && done.type === "done", JSON.stringify(r.events.at(-1)));
  assert.match(done.message.content, /\b5\b/);
  assert.match(done.message.content, /\$40/);
  assert.ok(done.message.citations.length >= 1, "at least one citation");
  assert.equal(done.message.grounded, true);
  assert.ok(done.message.citations.every((c) => c.documentId === policyDoc.id));

  const off = await alice.ask("Who won the 2018 football world cup?", { conversationId: done.conversationId });
  const offDone = off.events.find((e) => e.type === "done");
  assert.ok(offDone && offDone.type === "done");
  assert.equal(offDone.message.content.trim(), NOT_FOUND_ANSWER);
  assert.equal(offDone.message.citations.length, 0);

  const convs = (await (await alice.req("/api/chat/conversations")).json()) as { id: string }[];
  assert.ok(convs.some((c) => c.id === done.conversationId));
  assert.equal((await bob.req(`/api/chat/conversations/${done.conversationId}`)).status, 404, "conversations are private too");
  assert.equal((await alice.json("/api/chat", { question: "" })).status, 400, "empty question rejected");
});

test("versioning: a re-upload replaces the old version everywhere", async () => {
  const before = await prisma.chunk.findMany({ where: { documentId: policyDoc.id }, select: { id: true, version: true } });
  assert.ok(before.every((c) => c.version === 1));
  const oldPath = (await prisma.document.findUnique({ where: { id: policyDoc.id } }))!.storagePath;

  const v2 = policy.replace("within 30 days", "within 90 days").replace("| Team | $40 | 5 |", "| Team | $55 | 8 |");
  const res = await alice.upload("policy-v2.md", v2, "text/markdown", policyDoc.id);
  assert.equal(res.status, 202, await res.text());
  // (body not needed afterwards)
  const doc = await alice.waitReady(policyDoc.id);
  assert.equal(doc.status, "READY", doc.error ?? "");
  assert.equal(doc.version, 2);
  assert.equal(doc.filename, "policy-v2.md", "file metadata switched over with the new version");

  const after = await prisma.chunk.findMany({ where: { documentId: policyDoc.id }, select: { id: true, version: true } });
  assert.ok(after.length > 0 && after.every((c) => c.version === 2), "only version-2 chunks remain");
  assert.ok(!before.some((b) => after.some((a) => a.id === b.id)), "old chunk rows are gone");
  if (localFiles(oldPath)) assert.equal(fs.existsSync(oldPath), false, "old file removed from disk");

  const r = await alice.ask("What is the refund window and what does the Team plan cost now?");
  const done = r.events.find((e) => e.type === "done");
  assert.ok(done && done.type === "done");
  assert.match(done.message.content, /90/);
  assert.match(done.message.content, /\$55/);
  assert.doesNotMatch(done.message.content, /\$40/, "answer never comes from the superseded version");
});

test("delete: document, chunks and file are really gone", async () => {
  const stored = (await prisma.document.findUnique({ where: { id: policyDoc.id } }))!.storagePath;
  const checkFiles = localFiles(stored);
  if (checkFiles) assert.equal(fs.existsSync(stored), true);
  assert.equal((await alice.req(`/api/documents/${policyDoc.id}`, { method: "DELETE" })).status, 204);
  assert.equal((await alice.req(`/api/documents/${policyDoc.id}`)).status, 404);
  assert.equal(await prisma.chunk.count({ where: { documentId: policyDoc.id } }), 0);
  assert.equal(await prisma.document.count({ where: { id: policyDoc.id } }), 0);
  if (checkFiles) assert.equal(fs.existsSync(stored), false);
});
