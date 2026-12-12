"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await (mode === "login" ? api.login(email, password) : api.signup(email, password));
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const field =
    "mt-1 w-full rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[15px] outline-none focus:border-[#bdbdbd]";

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <h1 className="text-[30px] font-[550] tracking-[-0.9px]">DocChat</h1>
          <p className="mt-2 text-[13px] text-[var(--faint)]">
            {mode === "login" ? "Sign in to your documents." : "Create an account. Your documents are only ever visible to you."}
          </p>
        </div>
        <label className="block text-[12px] text-[var(--muted)]">
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
        </label>
        <label className="mt-4 block text-[12px] text-[var(--muted)]">
          Password {mode === "signup" && <span className="opacity-70">(8+ characters)</span>}
          <input
            type="password"
            required
            minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
        </label>
        {error && <p className="mt-3 text-[13px] text-[var(--red)]">{error}</p>}
        <button type="submit" disabled={busy} className="mt-6 w-full rounded-xl bg-[var(--accent)] px-4 py-3 text-[14px] text-white disabled:opacity-60">
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
        <p className="mt-5 text-center text-[12px] text-[var(--faint)]">
          {mode === "login" ? (
            <>No account? <Link className="text-[var(--ink)] underline" href="/signup">Sign up</Link></>
          ) : (
            <>Already have one? <Link className="text-[var(--ink)] underline" href="/login">Sign in</Link></>
          )}
        </p>
      </form>
    </main>
  );
}
