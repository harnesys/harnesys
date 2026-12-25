---
name: eval-playbook
description: "Optimize an agent with Eval Lab: presets and suites, variants, experiment, comparison, verdict and promotion, using the eval_preset, eval_suite, eval_variant, eval_experiment, eval_participant, eval_trial and eval_runner tools."
when_to_use: "Use when the owner asks to tune an agent, compare it with a model or an external runner, or benchmark a change before promoting it."
---

# Eval playbook

Loop: baseline → competitors → task → variants → experiment → compare → diagnose → verdict → promote.

1 **Baseline** agents_get (target agent: model, tools, skills, packs, permissions, instructions); eval_preset action "list" + eval_suite action "list"; eval_preset action "get" {presetKey} / eval_suite action "get" {suiteId, version?} for cases, criteria, scoring.
2 **Competitors** eval_runner action "list" (opencode/codex via org Toolchain PATH) → eval_runner action "models" {runnerId, query?}; external target {kind:"external", runnerId:"opencode", model:"provider/model", variant:"<effort>"}.
3 **Task** an existing suite, or eval_preset action "fork" {presetKey, name} / eval_suite action "create" {name, definition} with repo-relevant prompts, fixture files/workspaceRef, deterministic criteria (command, file_changed, test contains), a judge rubric only for subjective quality; edit cases with eval_suite action "create_version" {suiteId, baseVersion, definition}.
4 **Variants** eval_variant action "create" {name, source:{kind:"agent", agentId}, patch} — one focused patch each (instructions, model, skills, tools, packs, configPatch, defaultModeId, effort); iterate via source {kind:"variant", variantId} + patch. Variants are immutable — fork, never edit.
5 **Experiment** eval_experiment action "create" {title, suite, variants, participants, start?} — several coder variants + at least one external runner column, use label; repeatCount 2–3+, iterationOfBenchId to link rounds, start:false + eval_participant action "add"/"update" for a draft.
6 **Run** eval_experiment action "start" {benchId} → eval_experiment action "wait" {benchId, timeoutMs:60000} until timedOut:false.
7 **Compare** eval_variant action "compare" {benchId, participantIds?}: success rate, mean score, cost, steps, wall time, tool errors; check cost basis/coverage — notional cost proves nothing.
8 **Diagnose** eval_experiment action "get" {benchId, includeTrials:true} → eval_trial action "trace" {benchId, trialId} for failing criteria and hints; one cause per new round; eval_trial action "retry" {benchId, trialId} / eval_experiment action "run_participant" {benchId, participantId} for flaky trials, eval_experiment action "rerun" {benchId} for a round; eval_trial action "grade" {benchId, trialId?} for pending grades.
9 **Verdict** eval_trial action "set_verdict" {benchId, outcome:"winner", winnerParticipantId, notes}; any retry/rerun resets it to pending — set it again.
10 **Promote** eval_variant action "promote" with variantId, target{kind:"existing", agentId} (or "new", name...) + confirm:true, only after the owner confirms (it requests owner approval).

**Order** agent/suite read → eval_variant action "create" → eval_experiment action "create" → eval_experiment action "start" → eval_experiment action "wait" → eval_variant action "compare" / eval_trial action "trace" → eval_trial action "set_verdict" → owner confirmation → eval_variant action "promote".

**Winner** beats or matches baseline and external competitor on success rate and score at acceptable cost/steps with stable repeats.

**Traps** Eval tools change eval data only — the agent changes on eval_variant action "promote" (manual edits stay agents_manage action "update" / agent_change_set); never fabricate scores, report and trace pending/failed trials; one change per variant or nothing is attributable; report experiment link, winner, deltas, promoted agentId, unverified items.
