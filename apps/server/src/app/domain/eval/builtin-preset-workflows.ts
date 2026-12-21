import {
  deterministicPresetScoring,
  type EvalBuiltinPresetDefinition,
} from './builtin-preset-definition-helpers.ts';
import { WORKFLOW_CORE_EVAL_CASES } from './builtin-preset-workflow-cases.ts';
import { WORKFLOW_DECISION_EVAL_CASES } from './builtin-preset-workflow-decision-cases.ts';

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

const workflows: EvalBuiltinPresetDefinition = {
  key: 'workflows',
  definition: {
    schemaVersion: 1,
    name: 'Workflows',
    description:
      'Authoring, validation (including System One decision nodes, images/box and limits), template use, run control and failure handling for Harnesys Workflows with the workflow_* tools and the workflow-authoring skill (positive and negative cases).',
    tags: ['workflows', 'authoring', 'validation', 'tools'],
    defaultRepeats: 1,
    scoring: deterministicPresetScoring(),
    requirements: {
      tools: WORKFLOW_TOOL_REQUIREMENTS,
      skills: ['workflow-authoring'],
    },
    cases: [...WORKFLOW_CORE_EVAL_CASES, ...WORKFLOW_DECISION_EVAL_CASES],
  },
};

export const WORKFLOWS_EVAL_PRESET_DEFINITION: EvalBuiltinPresetDefinition = workflows;
export const WORKFLOWS_EVAL_PRESET_DEFINITIONS: readonly EvalBuiltinPresetDefinition[] = [
  WORKFLOWS_EVAL_PRESET_DEFINITION,
];
