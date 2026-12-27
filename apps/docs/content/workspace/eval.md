---
title: "Eval bench"
order: 9
description: "Compare agents, saved variants, and external CLI runners on pinned eval suites, with trials, scoring and judges, aggregates, reports, verdicts, scorecards, and agent tools."
---

## Concepts

An **eval** (internally a bench or Lab experiment) compares participants on one prompt per case, repeated a configurable number of times. It is either a single-prompt eval (no suite) or a Lab experiment pinned to a bundled preset or saved custom/imported suite.

- **Bench** — title, prompt, status (`draft`, `running`, `completed`), repeats (1–5), pinned suite snapshot, options (`seed`, `temperature`, `concurrency`), budget (`maxTrials`, `maxDurationMs`, `maxCostUsd`), origin (`user`/`agent` with ids), optional `iterationOfBenchId`, verdict, archive timestamp.
- **Participant** — board column with position, label, and target: org **agent**, saved **variant**, or **external** CLI runner (`opencode`, `codex`) with optional `model`, `effort`, `variant`.
- **Trial** — one (participant, case, repeat) cell with one or more **runs** (attempts).
- **Run** — status `queued`, `pending`, `running`, `completed`, `failed`, `cancelled`, `timed_out`; stores prompt, stats (steps, tool calls/errors, tokens, cost/basis), final text, error, thread/run link.
- **Suite** — immutable versioned cases/criteria pinned into the bench with a `v1:<sha256>` hash.
- **Score** — per-criterion result from `checker`, `judge`, or `human`.
- **Verdict** — `pending`, `winner` (`winnerParticipantId`), `tie`, or `inconclusive`, plus notes (≤10,000 chars), only on completed evals.
- **Scorecard** — immutable published snapshot of one variant participant's results.

Isolation is reported per participant: `shared_agent` (living-agent memory reused unless ephemeral is selected), `ephemeral_variant` (fresh temporary agent per trial), `external_pane` (isolated CLI home/pane per run). Memory isolation is `shared` (default) or `ephemeral`; a case overrides the suite, and ephemeral copies an agent per trial so memory starts empty (see [Memory](/knowledge/memory/)).

## Suites and variants

**Suites** are per org (`custom` or `imported`); every save creates an immutable version. Read-only bundled **presets** (version 1) can be forked: `code-fix` (Code Fix), `instruction-following` (Instruction Following), `tool-use` (Tool Use), `structured-output` (Structured Output), `answer-quality-rubric` (Answer Quality Rubric), and `skill-checklist` (Skill Checklist).

A definition holds `name` (≤120), `description` (≤4000), `tags` (≤20), `defaultRepeats` (1–5), `scoring`, `requirements`, optional `memory`, and 1–25 `cases`. A case has id (`[a-z0-9][a-z0-9_-]{0,63}`), title, a prompt or 1–20 user turns (total ≤20,000 chars), `workspace`, optional `limits` (`maxWallTimeMs`, `maxSteps`, `maxCostUsd`), memory override, up to 20 `criteria`, tags. Workspaces are `none`, `fixture` (≤32 files, 256 KB, relative paths), or `workspaceRef` to a folder. Requirements list tools, skills, runner ids (≤64 items, each ≤120 chars), and whether a workspace is required.

Editor tabs: **Basics**, **Scoring**, **Requirements**, **Cases**, **History**. Cases edit prompt/turns, fixtures, limits, memory, and checks; drafts persist in session storage per org/suite with per-section error counts.

**Criteria** (check types in the editor):

| Kind | Purpose |
| --- | --- |
| `text_non_empty`, `text_contains`, `text_not_contains`, `text_equals` | Final-text checks; contains supports case sensitivity (default off in the editor and when omitted), equals supports trimming |
| `final_json` | Parse final text as JSON and validate against a small JSON Schema subset |
| `file_exists`, `file_contains`, `file_sha256`, `file_changed` | Workspace artifact file checks |
| `command` | Run argv (≤32 args, timeout ≤120 s) in the workspace; rejected in imported suites |
| `limits` | Pass/fail checks for max steps, tool errors, wall time, input/output tokens, cost |
| `judge` | LLM rubric check with `rubric` and optional `minScore` (0–1) |
| `memory_has`, `memory_absent`, `memory_count` | Inspect stored memory by key/scope/text; multi-turn checks can set `afterTurn` |

Each criterion has a case-unique id, weight (default 1), and `required` (default true). `scoring` sets `passRule` (`all_required` default, or `weighted_threshold` with required 0–1 `passThreshold`), grader `precedence` (default `human → checker → judge`, ≥1, no duplicates), and optional `judgeModelRef {providerId, modelId}` (empty uses the org default chat model). Effective score comes from the first grader kind in precedence with a score; human `__overall__` overrides passed/score. A judge check uses `minScore` when set; otherwise the judge's `passed` field or score ≥ 0.5 decides. Judge output is strict JSON (`score`, optional `passed`/`confidence`, `rationale`, `citations`); unavailable judges leave criteria pending as `judge_unavailable`.

Suites can be duplicated, exported as a `harnesys.eval-suite` artifact (schema 1, ≤256 KB), or imported from JSON (file or paste; command checks are rejected). Deleting a suite removes its versions.

**Variants** are immutable agent-config snapshots for comparison without touching the org agent. Create from an existing agent, another variant, or an empty base with optional patch fields: `instructions` (≤20,000), `role`, `model`, `skills`, `tools`, `packs`, `defaultModeId`, `budgetUsdDaily`, `executionProfileId`, `defaultWorkspaceRef`, `configPatch` (≤64 KB; `__evalLab`/`evalLab` prefixes and prototype keys rejected). Variants store the full snapshot, hash, source refs, and patch. `Promote to agent` applies a snapshot to an existing agent or creates a new one after an explicit confirmation (`confirm: true`) and records a promotion entry. Diffing shows field-level changes against the source.

## Running trials

1. Open **New eval** from the Experiments sidebar menu (**New experiment**) or an agent link. Fill **Title** (1–120) and **Prompt / task** (≤20,000; required unless a suite is selected). Under **Suite and repeats**, pick **No suite — single prompt**, a preset, or a custom/imported suite, choose **Repeats** (1–5), and confirm the warning if the suite has command criteria. Presets and suites are managed from the sidebar's **Presets** and **Suites** entries.
2. **Create eval** opens the bench. **Add participant** lists active top-level **Agents**, saved **Variants**, and available **External runners** (`OpenCode`, `Codex`), searchable; unavailable runners show why (binary missing, not signed in, unsupported version). **Add & add another** keeps the dialog open; **Add N participants** closes it.
3. Click **Run** on a participant or **Run all** / **Run all again** in the header. The dispatcher plans case × repeat trials per participant and runs up to `concurrency` (default and max 4) concurrently. Starting requires a participant and no active runs.
4. Watch live SSE events (`run.started`, `text.delta`, `reasoning.delta`, `tool.started`/`tool.completed`, `usage`, `context`, `memory.snapshot`, terminal events) in each transcript. Header actions: **Cancel all**; per column **Cancel**, **Run again**, menu items **Participant settings**, **Duplicate participant**, **Duplicate & customize**, **Remove participant** (only with no runs while idle), **Open thread**, **Promote to agent** (variants). **Clear runs…** deletes runs, transcripts, scores, trials, and artifacts and returns the eval to Draft, keeping participants/settings/prompt. Also **Archive eval**, **Restore eval**, **Duplicate eval**, **Copy results link**, **Refresh**, **Delete eval…**.
5. **Participant settings** edits the column in the inspector: external runner/model/effort/variant, or agent/variant instructions, role, execution profile, skills, tools, mode, budget, model, config. Saving an agent/variant column creates a per-participant variant override (the org agent stays untouched); **Reset to agent** reverts. Edits require no runs on the participant and an idle bench.
6. Runs use prepared workspaces (fixtures copied or folder prepared) with a 15-minute default timeout or smaller case `maxWallTimeMs`/remaining deadline; exceeded runtime case limits cancel the run with a budget reason. `maxTrials` is validated at plan time (≤200 planned trials); `maxDurationMs` cancels queued/active runs with `budget_exceeded` at deadline; `maxCostUsd` stops queuing at the cap and marks `costCapUnverified` when any cost is unavailable. Isolation follows the participant kind, and external runners get sanitized CLI environments. Failed, timed-out, or cancelled trials retry individually (**Run failed (N)** in results or the trial drawer) as new attempts within the experiment budget.

After a run settles, artifacts (manifest, patch, files) are collected and the trial is auto-graded by checker and (if configured) judge criteria. Manual **Grade / regrade** is available in Scores and the trial drawer; existing auto scores skip (`auto_scores_exist`) unless regraded. Human scores are append-only and record criterion score/passed plus notes, or an **Overall override**.

## Scorecards and reports

The header toggles **Board** and **Results** (`?view=results`). Results show the verdict, best score, completed trials, cost, warnings, **Run failed** action, progress, experiment counters, deadline, and cost-cap warning. Tabs:

- **Matrix** — participants × cases × repeats showing pass/fail/run failed/pending/not run and score; clicking opens **Trial details** in the inspector (Run attempts, Scores & provenance, Diagnosis, Artifacts & patch, Trace timeline).
- **Aggregates** — per-participant success rate, score mean/median/stddev, outcome counts, stability and flaky cases, artifact manifest/final-text stability, metric means (steps, wall time, tool calls/errors, tokens), cost coverage/basis, top-mean badge, isolation badge, promotion for variants.
- **Scores** — verdict panel plus per-trial effective criteria, precedence, pending/judge-unavailable notices, grade button, overall override.
- **Diagnosis** — failure taxonomy (`run_failed`, `timed_out`, `cancelled`, `no_final_text`, `missed_check`, `wrong_tool`, `tool_loop`, `tool_errors`, `context_blowup`, `artifact_missing`, `artifact_mismatch`, `low_judge_score`), hints (`task_gap`, `variant_instability`, `env_or_grader_signal`), phase timeline (`understand`, `explore`, `edit`, `verify`, `respond`, `failed`).
- **Share & export** — copy Markdown summary, copy results link, **Download CSV**, **Download JSON** (v2 report: suite, variants, participants, trials, scores, artifacts, aggregates, determinism, diagnosis, warnings), **Publish scorecard**.

**Verdicts** require the bench to be `completed` (every participant has a terminal run); a winner needs a completed latest run, and non-winner outcomes reject a winner id.

**Scorecards** publish from a completed Lab experiment with a pinned suite and at least one graded variant participant; the publish request names the selected `variantId` (and optionally the matching `participantId` and a `label`). Publishing freezes suite key/version/hash, variant hash, aggregates, per-case outcomes, and failure counts; it excludes events, transcripts, and secrets. The **Benchmark scorecards** library lists, filters (agent, suite key, variant hash), views, and downloads them; agent inspectors show published scorecards. Report endpoints sit under `/orgs/:orgId/evals/:benchId` (`/report`, `/result`, `/compare`, `/scores`, `/trials/:trialId/trace`, `/publish`), with SSE at `/events`; scorecards at `/evals/scorecards`.

## Participant view

`GET /orgs/:orgId/evals/:benchId` returns `bench`, `verdict`, `lastEventSeq`, optional `experiment` (`variantCount`, `trialCount`, completed/running/queued/failed counts, per-participant isolation and run counters), and `participants`. Each `EvalParticipantView` has `id`, `position`, `target`, `label`, `createdAt`, `latestRun`, and all `runs` attempts with stats. The participant endpoint (`/evals/:benchId/participants/:participantId`) PATCHes target/label before runs; add/remove/run/cancel live on bench routes. All write routes require desk write access. Agent tools expose the same data in compact `participants` arrays.

## Evaluating agent changes

Hold an agent change in a **variant** and compare the original agent against it, or customize an agent column directly (writing a variant override). Variants run as fresh ephemeral agents per trial, leaving the live agent untouched; agent columns reuse living memory unless ephemeral isolation is set. Use repeats >1 to measure stability and flaky cases, and compare aggregates or the compare endpoint's deltas (success rate, mean score, cost, steps, wall time, tool errors, artifact stability). When the variant wins, **Promote to agent** applies the snapshot; publish a scorecard to freeze the result against suite and variant hashes.

Agents drive the same workflow through the manager eval packs: `eval_preset`, `eval_suite`, `eval_runner`, `eval_variant`, `eval_experiment`, `eval_participant`, `eval_trial` (list/get/create/start/rerun/cancel/run_participant/wait/compare/grade/set_verdict/promote; promotion is approval-gated and never automatic). Agent-created experiments record origin metadata and show an origin banner in Results.
