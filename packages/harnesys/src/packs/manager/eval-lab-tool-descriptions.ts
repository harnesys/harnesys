export const EVAL_LAB_TOOL_DESCRIPTIONS = [
  {
    name: 'eval_list_presets',
    description:
      'List built-in evaluation suites (presets) available in this workspace, optionally filtered by tag. Returns key, name, version, description, caseCount, defaultRepeats and flags for judge/command checks.',
  },
  {
    name: 'eval_list_variants',
    description:
      'List saved agent configuration variants in this workspace, optionally filtered by source agent. Variants are immutable snapshots used in Lab experiments; never changes an agent.',
  },
  {
    name: 'eval_create_variant',
    description:
      'Create an immutable Lab variant from an existing agent, another variant, or an empty base, with optional whitelisted changes (instructions, role, skills, tools, packs, model/mode config). Does not modify any agent.',
  },
  {
    name: 'eval_create_experiment',
    description:
      'Create a Lab experiment comparing variants on a preset or suite. Variants may reference saved variantIds or inline sourceAgentId with a patch (each inline variant is saved). Starts running by default (start=false creates a draft). Returns benchId, deepLink, status, variantIds and planned trialCount. Promotion is never automatic.',
  },
  {
    name: 'eval_start_experiment',
    description:
      'Start a draft Lab experiment (or resume planning), creating and dispatching its planned trials. Idempotent when nothing remains to run.',
  },
  {
    name: 'eval_get_experiment',
    description:
      'Read a compact Lab experiment report: progress, per-variant aggregates (success rate, score distribution, stability, steps, time, tokens, cost with coverage, artifact stability), top failure reasons, flaky cases and pending grades. Optional includeTrials returns up to 20 trial summaries. promotionHint reminds that promotion needs user confirmation.',
  },
  {
    name: 'eval_compare_variants',
    description:
      'Compare Lab experiment participants by case outcomes and aggregate deltas (success rate, mean score, cost, steps) against the baseline participant. Optional participantIds narrows the set.',
  },
  {
    name: 'eval_get_trial_trace',
    description:
      'Inspect one Lab trial: compact scores per criterion with rationale, failure diagnosis taxonomy and hints, and a bounded normalized event timeline (maxEvents 20-100). No raw transcripts or tool inputs/outputs.',
  },
  {
    name: 'eval_cancel_experiment',
    description:
      'Stop a running Lab experiment: cancels queued and active trials. Returns benchId and resulting status.',
  },
  {
    name: 'eval_list_experiments',
    description:
      'List recent Lab experiments in this workspace (limit 1-20) with title, status, created time, origin and deepLink.',
  },
] as const;
