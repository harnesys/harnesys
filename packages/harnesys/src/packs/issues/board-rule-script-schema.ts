import { SCRIPT_COMMENT_MODES, SCRIPT_PHASES, TriggerScriptShellSchema } from '@harnesys/contracts';

export const BOARD_RULE_SCRIPT_ACTION_PROPERTIES = {
  step: { type: 'string' },
  script: {
    type: 'object',
    description:
      'run_script: card workspace, board-script stdin, JSON verdict stdout; shell default bash, timeoutS default 30; exit 0=completed else failed/timeout/cancelled.',
    properties: {
      command: { type: 'string' },
      args: { type: 'array', items: { type: 'string' } },
      shell: { type: 'string', enum: [...TriggerScriptShellSchema.options] },
      timeoutS: { type: 'integer' },
      env: { type: 'object', additionalProperties: { type: 'string' } },
    },
    required: ['command'],
  },
  verdicts: { type: 'array', minItems: 1, items: { type: 'string' } },
  phase: {
    type: 'string',
    enum: [...SCRIPT_PHASES],
    description: 'gate default (suppresses dispatch) | effect (detached).',
  },
  comment: {
    type: 'string',
    enum: [...SCRIPT_COMMENT_MODES],
    description: 'always default | on_failure | never.',
  },
  workflowId: { type: 'string' },
  workflowVersion: { type: 'integer' },
  args: { type: 'object' },
};
