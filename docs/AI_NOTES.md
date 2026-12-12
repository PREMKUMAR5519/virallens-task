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
