---
name: eval-playbook
description: "Optimize an agent with Eval Lab: presets and suites, variants, experiment, comparison, verdict and promotion, using the eval_* tools."
when_to_use: "Use when the owner asks to tune an agent, compare it with a model or an external runner, or benchmark a change before promoting it."
---

# Eval playbook

Loop: baseline → competitors → task → variants → experiment → compare → diagnose → verdict → promote.

1 **Baseline** agents_get (target agent: model, tools, skills, packs, permissions, instructions); eval_list_presets + eval_list_suites; eval_get_preset/eval_get_suite for cases, criteria, scoring.
2 **Competitors** eval_list_runners (opencode/codex via org Toolchain PATH) → eval_list_runner_models{runnerId, query?}; external target {kind:"external", runnerId:"opencode", model:"provider/model", variant:"<effort>"}.
3 **Task** an existing suite, or eval_fork_preset/eval_create_suite with repo-relevant prompts, fixture files/workspaceRef, deterministic criteria (command, file_changed, test contains), a judge rubric only for subjective quality; edit cases with eval_create_suite_version{suiteId, baseVersion, definition}.
4 **Variants** eval_create_variant from {kind:"agent", agentId} — one focused patch each (instructions, model, skills, tools, packs, configPatch, defaultModeId, effort); iterate via {kind:"variant", variantId} + patch. Variants are immutable — fork, never edit.
5 **Experiment** eval_create_experiment{title, suite, variants, participants, start?} — several coder variants + at least one external runner column, use label; repeatCount 2–3+, iterationOfBenchId to link rounds, start:false + eval_add_participant/eval_update_participant for a draft.
6 **Run** eval_start_experiment → eval_wait_experiment{benchId, timeoutMs:60000} until timedOut:false.
7 **Compare** eval_compare_variants: success rate, mean score, cost, steps, wall time, tool errors; check cost basis/coverage — notional cost proves nothing.
8 **Diagnose** eval_get_experiment{includeTrials:true} → eval_get_trial_trace for failing criteria and hints; one cause per new round; eval_retry_trial/eval_run_participant for flaky trials, eval_rerun_experiment for a round.
9 **Verdict** eval_set_verdict{benchId, outcome:"winner", winnerParticipantId, notes}; any retry/rerun resets it to pending — set it again.
10 **Promote** eval_promote_variant with target{kind:"existing", agentId} (or "new") + confirm:true, only after the owner confirms (it requests owner approval).

**Order** agent/suite read → eval_create_variant → eval_create_experiment → eval_start_experiment → eval_wait_experiment → eval_compare_variants/eval_get_trial_trace → eval_set_verdict → owner confirmation → eval_promote_variant.

**Winner** beats or matches baseline and external competitor on success rate and score at acceptable cost/steps with stable repeats.

**Traps** eval_* change eval data only — the agent changes on eval_promote_variant (manual edits stay agents_update/agent_change_set); never fabricate scores, report and trace pending/failed trials; one change per variant or nothing is attributable; report experiment link, winner, deltas, promoted agentId, unverified items.
