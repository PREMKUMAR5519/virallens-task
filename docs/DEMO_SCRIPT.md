# Demo video script (target: 3–4 minutes)

## 0:00 — What it is (20 s)
"Dogear. Sign up, drop in documents, ask questions. Every answer points at the page it came from,
and when the documents don't have the answer, it says so."

## 0:20 — Upload and summary (40 s)
- Sign up as a fresh user. Drag the faculty PDF (13 pages, 420 rows of tables) onto the rail.
- Show status PROCESSING → READY, expand the card: auto summary, "13 tables, 420 rows".

## 1:00 — Grounded answers (60 s)
- "How many faculty are listed?" → "There are 420 faculty listed [1]". Click the citation,
  source panel shows the overview with the exact count.
- "Who is the most senior professor in the CSE department?" → answer with a table citation; click
  it; show the reconstructed table row on the exact page.
- "What is the college's parking policy?" → verbatim refusal. No guess.

## 2:00 — Privacy, versions, delete (50 s)
- Second browser (incognito), second user: empty library, same question refused — nothing leaks.
- Back to user one: "Upload new version" with the edited PDF/markdown. Ask the question whose
  answer changed; the new number comes back, old one never appears. Point at the version badge.
- Delete the document. Show the DB row count and the uploads folder: gone.

## 2:50 — The decision I'd defend hardest (40 s)
**Grounded or silent, plus full-read for small corpora.**
"Most RAG demos retrieve the top five chunks and let the model fill in the gaps. That is exactly how
you get a confident wrong answer about a contract. I made two choices: the model may only speak
from sources it cites, and must use one fixed sentence when the sources don't cover the question,
so refusal is testable. And when the whole document fits in the context, I send the whole
document in page order instead of a top-K sample, because 'summarise this' and 'how many' are the
questions people actually ask first, and top-K cannot answer them honestly. It costs a bigger
prompt on small documents. It buys answers you can check."

## 3:30 — Where the AI was wrong (20 s)
"Claude picked a model that no longer exists for new accounts, assumed a free tier that allows 20
requests a day was fine, and missed a crash in its own review that its own tests then found.
docs/AI_NOTES.md has all three."
