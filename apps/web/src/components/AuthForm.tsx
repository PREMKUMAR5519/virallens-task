"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLogin = mode === "login";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await (isLogin ? api.login(email, password) : api.signup(email, password));
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const field =
    "block h-12 w-full rounded-[7px] border border-[#e3e3e3] bg-white px-4 text-[15px] text-[var(--ink)] transition-colors placeholder:text-[#b5b5b5] focus:border-[var(--ink)]";

  return (
    <main className="relative min-h-screen bg-white">
      <Link href="/" className="absolute left-8 top-7 text-[15px] font-semibold tracking-[-0.3px] text-[var(--ink)]">
        Dogear
      </Link>

      <div className="mx-auto flex min-h-screen w-full max-w-[380px] flex-col justify-center px-6 py-24">
        <h1 className="text-[32px] font-[550] leading-tight tracking-[-1px]">{isLogin ? "Welcome back" : "Create your account"}</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-[var(--muted)]">
          {isLogin ? "Sign in to ask your documents anything." : "Your documents stay private to you. Every answer cites its source."}
        </p>

        <form onSubmit={submit} className="mt-10 space-y-5" noValidate={false}>
          <div>
            <label htmlFor="email" className="mb-2 block text-[12px] font-medium text-[#555]">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              autoFocus
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={field}
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-2 block text-[12px] font-medium text-[#555]">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete={isLogin ? "current-password" : "new-password"}
                placeholder={isLogin ? "Your password" : "At least 8 characters"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${field} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                tabIndex={-1}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#9a9a9a] transition-colors hover:text-[var(--ink)]"
              >
                {showPassword ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                    <path d="M9.9 5.1A10.9 10.9 0 0 1 12 5c5 0 9 4 10 7a11.8 11.8 0 0 1-3.2 4.4" />
                    <path d="M6.3 6.3C4.2 7.7 2.7 9.7 2 12c1 3 5 7 10 7a10.7 10.7 0 0 0 4.5-1" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12c1-3 5-7 10-7s9 4 10 7c-1 3-5 7-10 7S3 15 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-[13px] text-[var(--red)]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-2 h-12 w-full rounded-[7px] bg-[var(--ink)] text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "One moment…" : isLogin ? "Sign in" : "Create account"}
          </button>
        </form>

        <p className="mt-8 text-[13px] text-[var(--muted)]">
          {isLogin ? "New here? " : "Already have an account? "}
          <Link href={isLogin ? "/signup" : "/login"} className="font-medium text-[var(--ink)] underline-offset-4 hover:underline">
            {isLogin ? "Create an account" : "Sign in"}
          </Link>
        </p>
      </div>
    </main>
  );
}
