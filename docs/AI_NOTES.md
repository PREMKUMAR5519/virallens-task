# AI setup and notes

Built with Claude Code (Claude Fable 5.1) driving the terminal. `CLAUDE.md` at the repo root
is the standing instruction file. Key prompts are logged below as the build progresses.

## Where the AI was wrong, and how it was caught

### 1. Stale model names (caught before the first real request)
Claude confidently wrote `gemini-2.5-flash` as the default chat model and `thinkingBudget`
as a universal knob. Before wiring the UI I ran a 20-line script that listed the models the
key could see and sent one request to each candidate. Results:

| Model | Result |
|---|---|
| gemini-2.5-flash | 404: "no longer available to new users" |
| gemini-3.8-flash | works, **33 s** per reply (thinking on by default) |
| gemini-3.5-flash + thinkingBudget 0 | works, 1.7 s |
| gemini-3.5-flash-lite + thinkingBudget 0 | 400 invalid argument (wants `thinkingLevel`) |
| gemini-3.5-flash-lite + thinkingLevel minimal | works, 0.4 s |

Lesson: an LLM's knowledge of *other* LLMs' catalogues is always stale. Model ids are env
vars, defaults are the ones measured above, and the README tells reviewers how to re-check.

### 2. Assumed the free tier was generous (caught in browser testing, not in code review)
Claude picked `gemini-3.5-flash` after measuring latency, and never questioned its daily quota.
Twenty requests into the day the UI showed a raw 429: the free tier allows **20 requests per
day** on that model (it shares the `gemini-3.6-flash` bucket). Every unit test and curl check
had passed; only using the product like a reviewer would surfaced it. Fixes that came out of it:

- a fallback chain (`GEMINI_FALLBACK_MODELS`) that remembers which model is exhausted and for how
  long, so the product degrades to the lite model instead of failing;
- the chat error path now shows a sentence a person can act on instead of the provider's JSON;
- the README lists quota exhaustion as the number one operational risk.

Lesson: when the limiting factor is an external quota, test with the real volume of a real
session before calling anything done.

### 3. A crash the AI's "senior review" did not find, but its own tests did
When asked to review the project as a senior engineer, Claude listed plausible hardening items
(rate limits, headers, orphaned rows) and fixed them. None of that found the real bug. It surfaced
only when Claude wrote the end-to-end suite: the delete test ran while a previous test's document
was still being indexed in the background. Ingestion finished, tried to update a row that no longer
existed, threw inside its *own error handler*, and the unhandled rejection took the whole API down.

Fixes: the ingestion failure path uses `updateMany` and never throws; fire-and-forget calls carry a
`.catch`; a process-level `unhandledRejection` logger. The test suite now passes against both the
dev servers and the Docker stack.

Lesson: a code-reading review, human or AI, finds what it expects to find. A test that drives the
real system in an awkward order finds what nobody expected. Write the second kind first.

## Prompts that mattered
- The brief's six user quotes were pasted into `CLAUDE.md` as non-negotiables, so every later
  prompt was checked against them without being repeated.
- "Answer is not proper, tune it even more" (on a hedged count) led to deterministic table stats,
  full-read mode for small corpora and the "list first, then total" prompt rule.
- "Test this project completely, review it as a senior developer / recruiter" produced the e2e
  suite and entry 3 above.
