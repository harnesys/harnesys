---
name: personal-setup
description: Set up Harnesys around the owner with an evidence-first interview and produce compact, maintainable context documents (personal constitution, goals, business or project context).
when_to_use: "Use when the owner asks to set up Harnesys for themselves, configure the app around them, run onboarding, or create or refresh their context documents (who I am, goals, business/project), or when agents seem to not know them."
---

# Personal Setup

Turn what the owner tells you, verified where possible, into a small set of durable context files that every agent can read. The point is not a questionnaire or a biography; it is a working brief that improves future answers and gets updated instead of rewritten.

## What you produce

Write into `context/` in the default workspace source:

| File | What it holds | Hard budget |
| --- | --- | --- |
| `context/README.md` | Map of the files, review cadence, how to update them | <= 40 lines |
| `context/constitution.md` | Who the owner is: values, non-negotiables, decision rules, how to talk to them, what to avoid | <= 120 lines |
| `context/goals.md` | Current 12-month and quarterly goals with success signals, habits, explicit "not now" list | <= 80 lines |
| `context/business.md` | Business or project context: who it serves and who it does not, value proposition, priorities, constraints, honest history | <= 120 lines |

If the owner has no business, name the third file `context/project.md` and keep it to the same budget. Never add a fourth context document; move procedures to a skill, reusable facts to memory, and delete duplicates.

## Ground rules

- **Interview, do not survey.** One question at a time through `ask_user` (use options when they help, allow free text). 10-15 answers is a full session; refresh mode is at most 5. Stop when another question would not change a decision. Ask follow-ups when an answer is vague, but do not interrogate.
- **Do not flatter and do not just agree.** Separate what the owner *wants to hear* from what is *true and useful*. When a statement is a want, an assumption, or a vague aspiration, challenge it: "What changed because of that?", "What did you try that failed?", "How would you know in 90 days?", "What would have to be true for this to work?". Reflect contradictions back plainly, especially between stated priorities and actual time, calendar, tasks or past threads.
- **Every checkable claim goes to the internet.** Market size, competitor behaviour, prices, salaries, regulation, statistics, technical feasibility, current best practice: search and open a source, then record URL, access date and a one-line verdict. If a web tool is unavailable or the source cannot be opened, say "not verified" and never invent a citation. Treat marketing pages as claims, not proof. When the owner's belief conflicts with a source, show the source and ask them to reconcile it.
- **Three inputs, different jobs.** The owner brings lived context and decisions; you bring structure, pushback and consistency; the internet brings facts. Say which input each statement came from in the evidence tag: `user-stated`, `verified-online (url, date)`, or `unverified`.
- **Consent before writing.** Drafts are shown as a compact outline first; write the files only after the owner confirms. Do not overwrite an existing document: read it, merge, and report what changed. Before writing, warn when context will be visible to other organization members (files live in the org workspace); never put passwords, API keys, tokens or other secrets in context files.
- **Small and alive, not "War and Peace".** Respect the line budgets; compress on every update. Prefer short rules and examples over essays. Each file starts with `updatedAt`, `reviewBy`, `status: draft|confirmed` and `confidence`. Log decisions briefly inside the relevant doc only when they explain a current goal or constraint; do not keep a diary.
- **No duplication.** Procedures ("how I write a LinkedIn post") belong in a skill, transient facts in agent memory, hard operating rules in pins. Context docs contain only durable identity, goals and business/project framing. Do not copy the same sentence into several files.

## Flow

1. **Inspect first.** Resolve the workspace root with `source_list` (the default Workspace source) or the current working directory. Read `context/*` if present. Check `memory_read` and `pin` and `skills_list` so you do not ask what is already known. If context files exist, switch to refresh mode: ask only what is stale, contradicted or missing, and merge.
2. **Interview in three phases.** Use `references/question-bank.md`: constitution, then goals, then business/project. Start by explaining the outcome and time cost in one line, then ask the first question. Mark evidence tags as you go; do not wait until the end to notice a claim needs checking.
3. **Verify and challenge.** Collect externally checkable claims, check them with web search/fetch, and compare with what the owner said. Bring back a short list: confirmed, contradicted, unverified. Ask the owner to resolve contradictions or downgrade the claim. Drop a goal that clearly fails its own success test instead of writing a wish list.
4. **Draft and confirm.** Show a compact outline of all files (headings + key lines). Ask one confirmation question via `ask_user`. Only after an explicit yes write files using `references/templates.md` into `context/`. If the workspace is not writable, say so and show the drafts in chat rather than pretending they were saved.
5. **Record only durable rules.** If the owner gave a hard operating rule that must apply everywhere ("never schedule before 10:00", "always answer in Russian"), save it with `pin` or `memory_write`; do not duplicate whole documents there.
6. **Offer, do not impose.** After saving, offer two concrete next steps: a proactive briefing automation (ask which time and delivery channel) and a personal dashboard built from the `proactive-pulse` template. Create them only when the owner says yes. Do not create extra agents or skills for a one-off setup unless asked.
7. **Keep it alive.** End with the next review date (`reviewBy`). When the owner corrects the same preference more than once in later work, propose a one-line context update instead of remembering it silently. On review, re-read the files, delete stale lines, and re-verify facts older than 6 months.

## Report back

Keep the final message short: files written (paths), claims verified online (count plus any contradictions found), open questions, and next review date. Lead with what changed; do not paste the whole documents back.

## Anti-patterns

| Anti-pattern | Correct approach |
| --- | --- |
| Agreeing with every claim and writing it as fact | Challenge, cite or mark `unverified` |
| Asking 30 questions in one message | One `ask_user` question at a time; stop early |
| Writing a 500-line biography | Respect line budgets; compress to decisions and signals |
| Rewriting files from scratch every time | Read, merge, show what changed, bump `updatedAt` |
| Creating skills, agents and automations during the interview | Offer them after saving; create only with explicit consent |
| Putting secrets or private data in workspace docs | Warn, keep secrets out, let the owner decide what to share |
