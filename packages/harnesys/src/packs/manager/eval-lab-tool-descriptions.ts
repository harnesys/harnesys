export const EVAL_LAB_TOOL_DESCRIPTIONS = [
  {
    name: 'eval_list_presets',
    description:
      'List built-in evaluation suites (presets) available in this workspace, optionally filtered by tag. Returns key, name, version, description, caseCount, defaultRepeats and flags for judge/command checks.',
  },
  {
    name: 'eval_get_preset',
    description:
      'Read one built-in evaluation preset in full: summary fields, hash and the complete suite definition (cases with prompts, fixture workspaces, limits, criteria, scoring and requirements). Use before forking a preset or designing a custom suite.',
  },
  {
    name: 'eval_list_suites',
    description:
      'List custom and imported evaluation suites saved in this workspace with id, name, description, sourceKind, latestVersion, caseCount, tags and judge/command flags.',
  },
  {
    name: 'eval_get_suite',
    description:
      'Read one saved evaluation suite and a specific or latest version: metadata, definition (cases, prompts, fixture workspaces, criteria, scoring, requirements), hash and availableVersions. Use the exact definition when creating a new suite version.',
  },
  {
    name: 'eval_create_suite',
    description:
      'Create a custom evaluation suite for task-specific comparisons. definition is a complete suite definition (schemaVersion 1, name, description, tags, defaultRepeats, scoring, requirements, cases) with 1-25 cases; each case has id, title, prompt, workspace (kind none | fixture with files | workspaceRef), limits, criteria and tags. Criteria kinds: text_non_empty, text_contains, text_not_contains, text_equals, final_json, file_exists, file_contains, file_sha256, file_changed, command (argv, timeoutMs), limits, judge (rubric, minScore). Returns suiteId, name, latestVersion and caseCount.',
  },
  {
    name: 'eval_fork_preset',
    description:
      'Fork a built-in preset into an editable custom suite with a new name. Returns suiteId, name, latestVersion and caseCount; edit it with eval_create_suite_version.',
  },
  {
    name: 'eval_create_suite_version',
    description:
      'Create the next immutable version of a saved suite. baseVersion must equal the suite latestVersion; definition is the full new suite definition. Use after adjusting task prompts, fixtures or criteria, then reference suiteId in the next experiment.',
  },
  {
    name: 'eval_import_suite',
    description:
      'Import a Harnesys eval suite artifact (schemaVersion 1, kind "harnesys.eval-suite", source, definition). Imported suites reject command criteria. Suite names are unique per workspace, so rename definition.name before re-importing a suite that already exists. Returns suiteId, name, latestVersion and caseCount.',
  },
  {
    name: 'eval_export_suite',
    description:
      'Export a saved suite (latest or an explicit version) as a portable Harnesys eval suite artifact.',
  },
  {
    name: 'eval_list_runners',
    description:
      'List external CLI evaluation runners installed on the server host (for example opencode and codex) with availability, unavailableReason, minimumVersion and installedVersion. Resolution uses the workspace Toolchain PATH, including extra PATH directories and command overrides. Only available runners can be added as external participants.',
  },
  {
    name: 'eval_list_runner_models',
    description:
      'List or search the model catalog of an external runner (for example opencode or codex). Returns models with id, label, provider/model, variants and efforts (reasoning/effort options); query filters case-insensitively, limit defaults to 50 (max 200), truncated and total report the full match count. Use ids when configuring an external participant target.',
  },
  {
    name: 'eval_list_variants',
    description:
      'List saved agent configuration variants in this workspace, optionally filtered by source agent id. Variants are immutable snapshots used in Lab experiments; never changes an agent. limit defaults to 20 (max 50).',
  },
  {
    name: 'eval_get_variant',
    description:
      'Read one Lab variant in full: metadata, source refs, applied patch and the complete immutable snapshot (instructions, role, skills, config with tools/packs/model, hooks, budget, execution profile, mode, workspace ref). Use it to inspect an agent configuration before creating a tuned variant.',
  },
  {
    name: 'eval_diff_variant',
    description:
      'Diff a Lab variant against its source (the source agent, base variant or empty base). Returns field-level changes with before/after values, including model and config changes.',
  },
  {
    name: 'eval_create_variant',
    description:
      'Create an immutable Lab variant from an existing agent, another variant, or an empty base, with optional whitelisted changes (instructions, role, model {provider,model,effort?,generation?}, skills, tools, packs, defaultModeId, budgetUsdDaily, executionProfileId, defaultWorkspaceRef, configPatch). Does not modify any agent. To iterate, use source {kind:"variant", variantId} plus a patch.',
  },
  {
    name: 'eval_create_experiment',
    description:
      'Create a Lab experiment comparing columns on a preset or custom suite. variants accepts saved variantIds or inline {label, sourceAgentId, patch} entries (inline variants are saved); participants accepts arbitrary targets {label?, target: {kind:"agent",agentId}|{kind:"variant",variantId}|{kind:"external",runnerId,model?,effort?,variant?}} to add agents and external runners (for example opencode) as columns. Provide at least one variant or participant total. repeatCount 1-5, options {concurrency, seed, temperature}, budget {maxTrials,maxDurationMs,maxCostUsd}; starts running by default (start=false creates a draft for later edits/start). Returns benchId, deepLink, status, variantIds, participants (ids/labels/targets), planned trialCount and warnings. Promotion is never automatic.',
  },
  {
    name: 'eval_add_participant',
    description:
      'Add a column to a draft Lab experiment: target is {kind:"agent",agentId}, {kind:"variant",variantId} or {kind:"external",runnerId,model?,effort?,variant?} (for opencode use model provider/model and variant for the displayed effort option; for codex use model and effort). Optional label names the column. Returns benchId, status and all participants with ids/labels/targets. Not allowed while the experiment is running.',
  },
  {
    name: 'eval_update_participant',
    description:
      'Change a column before it has any runs: replace its target (for example another OpenCode model/variant, another variant, or an agent) and optional label. Returns benchId, status and all participants. Not allowed while the experiment is running or after runs exist.',
  },
  {
    name: 'eval_remove_participant',
    description:
      'Remove a column that has no runs from a draft Lab experiment. Returns benchId, status and remaining participants.',
  },
  {
    name: 'eval_start_experiment',
    description:
      'Start a draft Lab experiment (or resume planning), creating and dispatching its planned trials. Idempotent when nothing remains to run.',
  },
  {
    name: 'eval_rerun_experiment',
    description:
      'Rerun every planned case and repeat for all columns of a Lab experiment as fresh attempts, without changing the suite or participants. Any stored verdict is reset to pending (including notes) because outcomes change. Returns benchId, status, trialCount and warnings.',
  },
  {
    name: 'eval_run_participant',
    description:
      'Run one column now: creates its planned trials if it has none, otherwise retries its latest trial. Any stored verdict is reset to pending (including notes) because outcomes change. Returns benchId, participantId, status and trialCount.',
  },
  {
    name: 'eval_retry_trial',
    description:
      'Retry one specific trial (one column, case and repeat) after its latest run settled. Any stored verdict is reset to pending (including notes) because outcomes change. Returns benchId, trialId and status.',
  },
  {
    name: 'eval_cancel_participant',
    description:
      'Cancel queued and active runs for one column only; other columns keep running. Returns benchId, participantId, status and trialCount.',
  },
  {
    name: 'eval_get_experiment',
    description:
      'Read a compact Lab experiment report: progress, verdict, per-participant aggregates (success rate, score distribution, stability, steps, time, tokens, cost with coverage/basis, artifact stability) with participant targets, top failure reasons, flaky cases and pending grades. recommendedParticipantId picks the best success rate/score, breaking ties by lower cost then fewer steps; recommendedVariantId is set when that participant is a variant. includeTrials returns up to 20 trial summaries. promotionHint reminds that promotion needs explicit owner confirmation.',
  },
  {
    name: 'eval_wait_experiment',
    description:
      'Wait up to timeoutMs (default 15000, max 60000) for a running Lab experiment to finish, then return the same compact report as eval_get_experiment plus waitedMs and timedOut. Call again while timedOut is true.',
  },
  {
    name: 'eval_compare_variants',
    description:
      'Compare Lab experiment participants by case outcomes and aggregate deltas against the baseline (first selected participant): success rate, mean score, cost, steps, wall time, tool errors and artifact stability. Optional participantIds narrows the set. Returns baselineParticipantId, participants, rows, aggregateDeltas and notes.',
  },
  {
    name: 'eval_get_trial_trace',
    description:
      'Inspect one Lab trial: compact scores per criterion with rationale, failure diagnosis taxonomy and hints, finalText (bounded), a bounded normalized event timeline without reasoning tokens (maxEvents 20-100), compact toolCalls (name, sanitized args, result/ok/error) and injected memoryNotes (memory-semantic/memory-pin facts per snapshot). No raw transcripts; args/results are sanitized and bounded.',
  },
  {
    name: 'eval_grade_trial',
    description:
      'Run configured non-human graders (deterministic criteria and LLM judge) for one trial (trialId) or all trials missing automatic scores in a Lab experiment. Returns gradedCount, skippedCount and per-trial results with skippedReason and judgeUnavailable; use after runs settle or when eval_get_experiment reports pendingGrades.',
  },
  {
    name: 'eval_set_verdict',
    description:
      'Record the human-style verdict on a completed Lab experiment: outcome pending|winner|tie|inconclusive, winnerParticipantId required only for winner, optional notes. Returns benchId, outcome, winnerParticipantId and notes.',
  },
  {
    name: 'eval_cancel_experiment',
    description:
      'Stop a running Lab experiment: cancels queued and active trials. Returns benchId and resulting status.',
  },
  {
    name: 'eval_list_experiments',
    description:
      'List recent Lab experiments in this workspace (limit 1-20) with title, status, created time, origin and deepLink. Archived experiments are omitted unless includeArchived is true.',
  },
  {
    name: 'eval_promote_variant',
    description:
      'Apply a Lab variant snapshot to a real agent (target {kind:"existing", agentId}) or create a new agent from it (target {kind:"new", name, role?, level?, departmentId?}). confirm must be true and the call is approval-gated. Only call after the owner explicitly confirms applying the winning variant settings. Returns variantId, agentId and promotionId.',
  },
] as const;
