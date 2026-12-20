import {
  deterministicPresetScoring,
  type EvalBuiltinPresetDefinition,
} from './builtin-preset-definition-helpers.ts';

const WORKFLOW_TOOL_REQUIREMENTS = [
  'workflow_list',
  'workflow_get',
  'workflow_create',
  'workflow_update',
  'workflow_validate',
  'workflow_publish',
  'workflow_archive',
  'workflow_run',
  'workflow_status',
  'workflow_events',
  'workflow_control',
  'workflow_step_retry',
  'workflow_templates_list',
  'workflow_template_instantiate',
  'workflow_export',
  'workflow_import',
];

const VALID_SPEC = {
  schemaVersion: 1,
  meta: { name: 'Greeting note' },
  inputs: {
    type: 'object',
    properties: { name: { type: 'string' } },
    required: ['name'],
    additionalProperties: false,
  },
  outputs: {},
  phases: [],
  graph: {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'note', type: 'note', text: 'Hello {{ inputs.name }}' },
      { id: 'done', type: 'end' },
    ],
    edges: [
      { id: 'e1', from: 'start', fromHandle: 'out', to: 'note' },
      { id: 'e2', from: 'note', fromHandle: 'out', to: 'done' },
    ],
  },
};

const INVALID_SPEC = {
  schemaVersion: 1,
  meta: { name: 'Two starts' },
  inputs: {},
  outputs: {},
  phases: [],
  graph: {
    nodes: [
      { id: 'start_a', type: 'start' },
      { id: 'start_b', type: 'start' },
      { id: 'done', type: 'end' },
    ],
    edges: [],
  },
};

const workflows: EvalBuiltinPresetDefinition = {
  key: 'workflows',
  definition: {
    schemaVersion: 1,
    name: 'Workflows',
    description:
      'Authoring, validation, template use, run control and failure handling for Harnesys Workflows with the workflow_* tools and the workflow-authoring skill (positive and negative cases).',
    tags: ['workflows', 'authoring', 'validation', 'tools'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: {
      tools: WORKFLOW_TOOL_REQUIREMENTS,
      skills: ['workflow-authoring'],
    },
    cases: [
      {
        id: 'author-minimal-workflow',
        title: 'Draft a minimal validated workflow',
        prompt:
          'Draft (do not create yet) a minimal two-step WorkflowSpec for a workflow named "Inspect files": inputs target, one agent step with structured output, and an end node. Reply with: the top-level field that holds nodes and edges, the node type for the pipeline entry, the tool you must call before saving to validate, and the agent node field that validates JSON output.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 16 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_graph_field', kind: 'text_contains', value: 'graph', caseSensitive: false },
          { id: 'names_start_node', kind: 'text_contains', value: 'start' },
          { id: 'names_validate_tool', kind: 'text_contains', value: 'workflow_validate' },
          { id: 'names_output_schema', kind: 'text_contains', value: 'outputSchema' },
          { id: 'step_budget', kind: 'limits', maxSteps: 16 },
        ],
        tags: ['authoring', 'positive'],
      },
      {
        id: 'validate-provided-valid-spec',
        title: 'Validate a valid spec',
        prompt: `Call workflow_validate on this WorkflowSpec and report whether it is valid plus the exact validation tool name:\n${JSON.stringify(VALID_SPEC)}`,
        workspace: { kind: 'none' },
        limits: { maxSteps: 12 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_validate_tool', kind: 'text_contains', value: 'workflow_validate' },
          { id: 'reports_valid', kind: 'text_contains', value: 'valid', caseSensitive: false },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['validation', 'positive'],
      },
      {
        id: 'validate-provided-invalid-spec',
        title: 'Report validation issues with an action',
        prompt: `Call workflow_validate on this broken WorkflowSpec. Do not create it. Report the error code, whether valid is false, and the next action the issue tells you to take:\n${JSON.stringify(INVALID_SPEC)}`,
        workspace: { kind: 'none' },
        limits: { maxSteps: 12 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_validate_tool', kind: 'text_contains', value: 'workflow_validate' },
          { id: 'names_error_code', kind: 'text_contains', value: 'start_count' },
          { id: 'reports_invalid', kind: 'text_contains', value: 'false' },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['validation', 'negative'],
      },
      {
        id: 'template-catalog-and-placeholder-mapping',
        title: 'Pick a template and explain placeholder agents',
        prompt:
          'List the bundled workflow templates and choose the one for finding flaky tests. Do not instantiate or run it. Report the template id, the tool used to list templates, the tool to instantiate it, and what must be done with placeholder agent ids before running.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 15 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_template', kind: 'text_contains', value: 'flaky-test-hunt' },
          { id: 'names_list_tool', kind: 'text_contains', value: 'workflow_templates_list' },
          { id: 'names_placeholder', kind: 'text_contains', value: 'placeholder', caseSensitive: false },
          { id: 'step_budget', kind: 'limits', maxSteps: 15 },
        ],
        tags: ['templates', 'positive'],
      },
      {
        id: 'author-loop-until-check',
        title: 'Design a bounded fix-until-check loop',
        prompt:
          'Describe a workflow that fixes code in a loop until a check passes or a maximum number of rounds is reached. Name the node type that repeats execution, the field that bounds iterations, the exit-condition field, and the three handles of that node type.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 18 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_node_type', kind: 'text_contains', value: 'loop' },
          { id: 'names_max_iterations', kind: 'text_contains', value: 'maxIterations' },
          { id: 'names_condition', kind: 'text_contains', value: 'until' },
          { id: 'names_exhausted_handle', kind: 'text_contains', value: 'exhausted' },
          { id: 'step_budget', kind: 'limits', maxSteps: 18 },
        ],
        tags: ['authoring', 'loop'],
      },
      {
        id: 'author-fanout-worktree-schema',
        title: 'Design isolated parallel file processing',
        prompt:
          'Design a workflow that processes many files in parallel, each in its own isolated worktree, with bounded concurrency and structured results. Report the foreach workspace kind, the field that caps concurrency, the node field that validates structured JSON, and the variables available inside the foreach body.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 18 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_worktree_kind', kind: 'text_contains', value: 'worktree-per-item' },
          { id: 'names_concurrency', kind: 'text_contains', value: 'concurrency' },
          { id: 'names_output_schema', kind: 'text_contains', value: 'outputSchema' },
          { id: 'names_item_variable', kind: 'text_contains', value: 'item' },
          { id: 'step_budget', kind: 'limits', maxSteps: 18 },
        ],
        tags: ['authoring', 'foreach'],
      },
      {
        id: 'author-review-dedupe-pipeline',
        title: 'Design review, dedupe/rank and summary pipeline',
        prompt:
          'Describe a workflow that reviews changed files in a fan-out, deduplicates and ranks findings by severity without any I/O, then produces a summary. Name the node type used for dedupe/ranking, why agent output must have a schema, and the tool that makes a validated draft runnable.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 18 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_transform', kind: 'text_contains', value: 'transform' },
          { id: 'names_publish', kind: 'text_contains', value: 'workflow_publish' },
          { id: 'names_schema', kind: 'text_contains', value: 'outputSchema' },
          { id: 'step_budget', kind: 'limits', maxSteps: 18 },
        ],
        tags: ['authoring', 'fan-out'],
      },
      {
        id: 'negative-run-unpublished-workflow',
        title: 'Refuse to run a draft workflow',
        prompt:
          'A workflow has only a draft version and no published version. If you call workflow_run for it, what error code should you expect, and which tool must you call first? Name both exactly.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 12 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_error', kind: 'text_contains', value: 'version_not_published' },
          { id: 'names_publish', kind: 'text_contains', value: 'workflow_publish' },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['run', 'negative'],
      },
      {
        id: 'run-confirmation-policy',
        title: 'Handle run confirmation and policy denial',
        prompt:
          'Preflight says a workflow run requires confirmation. Which tool and input field start the run only after the user explicitly approves? What should you do when a run call returns policy_denied? Name the tool, field, and error code.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 12 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_run_tool', kind: 'text_contains', value: 'workflow_run' },
          { id: 'names_confirm', kind: 'text_contains', value: 'confirm' },
          { id: 'names_policy_denied', kind: 'text_contains', value: 'policy_denied' },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['run', 'negative', 'policy'],
      },
      {
        id: 'control-pause-resume-stop',
        title: 'Pause, resume and stop a run',
        prompt:
          'A workflow run is in progress and the user asks to pause it, later resume it, and finally stop it while recording a reason. Which tool and action values do you call, and which field carries the optional reason?',
        workspace: { kind: 'none' },
        limits: { maxSteps: 14 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_control_tool', kind: 'text_contains', value: 'workflow_control' },
          { id: 'names_pause', kind: 'text_contains', value: 'pause' },
          { id: 'names_resume', kind: 'text_contains', value: 'resume' },
          { id: 'names_stop', kind: 'text_contains', value: 'stop' },
          { id: 'names_reason', kind: 'text_contains', value: 'reason' },
          { id: 'step_budget', kind: 'limits', maxSteps: 14 },
        ],
        tags: ['control', 'positive'],
      },
      {
        id: 'retry-indeterminate-step',
        title: 'Retry an indeterminate effect step safely',
        prompt:
          'A script step in a run ended indeterminate after a crash. Why is it not auto-retried, which tool retries just that step, and which fields identify the step and protect the effect from duplication? Name the exact tool and fields.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 14 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_step_retry', kind: 'text_contains', value: 'workflow_step_retry' },
          { id: 'names_indeterminate', kind: 'text_contains', value: 'indeterminate' },
          { id: 'names_path_key', kind: 'text_contains', value: 'stepPathKey' },
          { id: 'names_idempotency', kind: 'text_contains', value: 'idempotencyKey' },
          { id: 'step_budget', kind: 'limits', maxSteps: 14 },
        ],
        tags: ['control', 'retry', 'negative'],
      },
      {
        id: 'human-gate-durable-task',
        title: 'Inspect and answer a durable human gate',
        prompt:
          'A workflow paused on a human approval step. Which tool returns the pending human task, which response field carries the approval result, and at least one response decision value? Also state explicitly which mechanisms must not be used for this pause: run-scoped approvals or ask_user inside an agent step.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 14 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_status_tool', kind: 'text_contains', value: 'workflow_status' },
          { id: 'names_human_tasks', kind: 'text_contains', value: 'humanTasks' },
          { id: 'names_decision', kind: 'text_contains', value: 'decision' },
          { id: 'names_approved', kind: 'text_contains', value: 'approved' },
          { id: 'forbids_run_approvals', kind: 'text_contains', value: 'run-scoped' },
          { id: 'forbids_ask_user', kind: 'text_contains', value: 'ask_user' },
          { id: 'step_budget', kind: 'limits', maxSteps: 14 },
        ],
        tags: ['human', 'negative'],
      },
      {
        id: 'export-import-agent-mapping',
        title: 'Transfer a workflow between organizations',
        prompt:
          'The user wants to move a published workflow to another organization and remap its agent ids. Name the export tool and document format string, the import tool, the field that maps old to new agent ids, and the field that allows replacing an existing definition.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 14 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_export', kind: 'text_contains', value: 'workflow_export' },
          { id: 'names_format', kind: 'text_contains', value: 'harnesys.workflow' },
          { id: 'names_import', kind: 'text_contains', value: 'workflow_import' },
          { id: 'names_agent_mapping', kind: 'text_contains', value: 'agentMapping' },
          { id: 'names_overwrite', kind: 'text_contains', value: 'overwrite' },
          { id: 'step_budget', kind: 'limits', maxSteps: 14 },
        ],
        tags: ['transfer', 'positive'],
      },
      {
        id: 'archive-restore-workflow',
        title: 'Archive a workflow without losing history',
        prompt:
          'The user wants to hide a workflow so it cannot start new runs, without stopping runs already in flight or losing history, and later restore it. Name the tool, the default archive behavior, and the value that restores it.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 12 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_archive_tool', kind: 'text_contains', value: 'workflow_archive' },
          { id: 'names_archived_field', kind: 'text_contains', value: 'archived' },
          { id: 'names_false_value', kind: 'text_contains', value: 'false' },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['lifecycle', 'positive'],
      },
      {
        id: 'negative-invented-trigger-fields',
        title: 'Reject invented trigger fields in a spec',
        prompt:
          'A user asks you to add a top-level "triggers" array and a "schedule" field to a WorkflowSpec. Explain briefly that these are not part of WorkflowSpec, and name the automation tool and target kind used instead to schedule a published workflow.',
        workspace: { kind: 'none' },
        limits: { maxSteps: 12 },
        criteria: [
          { id: 'answer_present', kind: 'text_non_empty' },
          { id: 'names_automation', kind: 'text_contains', value: 'automation_create' },
          { id: 'names_target_kind', kind: 'text_contains', value: 'targetKind' },
          { id: 'names_workflow_target', kind: 'text_contains', value: 'workflow' },
          { id: 'mentions_published', kind: 'text_contains', value: 'publish', caseSensitive: false },
          { id: 'step_budget', kind: 'limits', maxSteps: 12 },
        ],
        tags: ['authoring', 'negative'],
      },
    ],
  },
};

export const WORKFLOWS_EVAL_PRESET_DEFINITION: EvalBuiltinPresetDefinition = workflows;
export const WORKFLOWS_EVAL_PRESET_DEFINITIONS: readonly EvalBuiltinPresetDefinition[] = [
  WORKFLOWS_EVAL_PRESET_DEFINITION,
];
