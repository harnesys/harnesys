import type {
  RuleAction,
  RuleTrigger,
  ScriptCommentMode,
  ScriptPhase,
  ScriptSettledOutcome,
  TriggerScript,
  WorkflowSettledOutcome,
} from '@harnesys/contracts';

export type RunScriptAction = Extract<RuleAction, { type: 'run_script' }>;
export type RunWorkflowAction = Extract<RuleAction, { type: 'run_workflow' }>;
export type RunSettledTrigger = Extract<RuleTrigger, { type: 'run_settled' }>;
export type ScriptSettledTrigger = Extract<RuleTrigger, { type: 'script_settled' }>;
export type WorkflowSettledTrigger = Extract<RuleTrigger, { type: 'workflow_settled' }>;
export type {
  ScriptCommentMode,
  ScriptPhase,
  ScriptSettledOutcome,
  TriggerScript,
  WorkflowSettledOutcome,
};

export const SCRIPT_STEP_PATTERN = /^[a-z0-9][a-z0-9_-]{0,48}$/;
export const VERDICT_TOKEN_PATTERN = /^[a-z0-9][a-z0-9_-]{0,38}$/;

export const SCRIPT_SETTLED_OUTCOMES: readonly ScriptSettledOutcome[] = [
  'completed',
  'failed',
  'timeout',
  'cancelled',
];

export const WORKFLOW_SETTLED_OUTCOMES: readonly WorkflowSettledOutcome[] = [
  'completed',
  'failed',
  'timeout',
  'cancelled',
];

export const SCRIPT_PHASES: readonly ScriptPhase[] = ['gate', 'effect'];
export const SCRIPT_COMMENT_MODES: readonly ScriptCommentMode[] = ['always', 'on_failure', 'never'];

export function normalizeScriptStep(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidScriptStep(value: string): boolean {
  return SCRIPT_STEP_PATTERN.test(value);
}

export function parseVerdictTokens(
  text: string,
  options: { allowEmpty?: boolean } = {},
): string[] | null {
  const tokens = [
    ...new Set(
      text
        .toLowerCase()
        .split(/[,\s]+/)
        .filter((token) => token !== ''),
    ),
  ];
  if (tokens.length > 20 || (tokens.length === 0 && options.allowEmpty !== true)) {
    return null;
  }
  return tokens.every((token) => VERDICT_TOKEN_PATTERN.test(token)) ? tokens : null;
}
