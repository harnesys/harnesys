# Context document templates

Keep the frontmatter and headings; fill only what is supported by the interview or a cited source. Delete empty sections and inline guidance text in the final files.

## `context/README.md` (<= 40 lines)

```markdown
# Context

Short map of the owner's context files. Agents: read these before personalizing advice or plans.

| File | Read when |
| --- | --- |
| `constitution.md` | Tone, values, decision rules, hard lines |
| `goals.md` | Planning, prioritization, weekly review |
| `business.md` | Strategy, customers, pricing, launches |

## Hygiene
- One owner: the person this workspace serves. Update instead of rewriting.
- Budgets: constitution <= 120 lines, goals <= 80, business <= 120. Compress on update.
- Review cadence: quarterly, or when a goal or business constraint changes.
- Evidence tags: `user-stated`, `verified-online (url, date)`, `unverified`.
- Procedures live in skills, transient facts in memory, secrets never here.
- Last updated: YYYY-MM-DD. Next review: YYYY-MM-DD.
```

## `context/constitution.md`

```markdown
---
updatedAt: YYYY-MM-DD
reviewBy: YYYY-MM-DD
status: draft
confidence: medium
---

# Personal constitution

## Core values
- Value — what it means in practice, with one recent example.

## Hard lines
- Never ...

## How to work with me
- Communication: ...
- Pushback: where to challenge me and where to just execute.
- Decisions I keep for myself: ...

## Decision rules
- If ..., then ...

## What drains me / what to delegate
- ...
```

## `context/goals.md`

```markdown
---
updatedAt: YYYY-MM-DD
reviewBy: YYYY-MM-DD
status: draft
confidence: medium
---

# Goals

## 12-month outcome
- Outcome: ...
- Success signal: ...
- Evidence: user-stated | verified-online | unverified

## This quarter
| Goal | Success signal | Status | Risk / dependency |
| --- | --- | --- | --- |
| ... | ... | ... | ... |

## Explicitly not now
- ...

## Habits / constraints that protect the goals
- ...

## Assumptions to re-check
- Claim — source or "unverified", date, what would change our mind.
```

## `context/business.md` (or `project.md`)

```markdown
---
updatedAt: YYYY-MM-DD
reviewBy: YYYY-MM-DD
status: draft
confidence: medium
---

# Business context

## What it is
- One-sentence description.

## Who it serves / who it does not
- Best-fit customer: ...
- Not for: ...

## Value proposition
- Real alternative customers use today: ...
- Why they choose us: ...

## Current priorities and constraints
- Next 90 days: ...
- Blockers: budget, team, time, geography, regulation.

## Honest history that explains current choices
- ...

## Verified claims and sources
| Claim | Verdict | Source | Checked |
| --- | --- | --- | --- |
| ... | confirmed / contradicted / unverified | URL or "user-stated" | YYYY-MM-DD |

## Open questions
- ...
```

## Update checklist

1. Re-read the existing file; do not replace it with a fresh draft.
2. Merge new confirmed facts; remove or mark superseded lines instead of piling up history.
3. Re-check claims older than 6 months before repeating them as facts.
4. Confirm the file is within budget; if over, move procedures to a skill and facts to memory.
5. Bump `updatedAt` and `reviewBy`; set `status: confirmed` after the owner approves.
