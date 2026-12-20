import {
  SCRIPT_COMMENT_MODES,
  SCRIPT_PHASES,
  TRIGGER_JOB_SCRIPT_TIMEOUT_MAX_S,
  TriggerScriptShellSchema,
} from '@harnesys/contracts';

export const BOARD_RULE_SCRIPT_ACTION_PROPERTIES = {
  step: {
    type: 'string',
    pattern: '^[a-z0-9][a-z0-9_-]{0,48}$',
    description:
      'Required for run_script: lowercase slug identifying this script step; script_settled triggers reference it.',
  },
  script: {
    type: 'object',
    description:
      'Required for run_script: runs in the card workspace with the board-script JSON document on stdin. stdout must be one JSON object; its verdict must match the verdicts declared on the action. Exit 0 = completed (with declared verdicts an invalid or missing JSON verdict settles failed), non-zero = failed, timeout = timeout.',
    properties: {
      command: {
        type: 'string',
        minLength: 1,
        maxLength: 8000,
        description: 'Command to run (required).',
      },
      args: {
        type: 'array',
        maxItems: 64,
        items: { type: 'string', maxLength: 4000 },
        description: 'Optional command arguments.',
      },
      shell: {
        type: 'string',
        enum: [...TriggerScriptShellSchema.options],
        description: 'Optional shell; defaults to bash.',
      },
      timeoutS: {
        type: 'integer',
        minimum: 1,
        maximum: TRIGGER_JOB_SCRIPT_TIMEOUT_MAX_S,
        description:
          'Optional timeout in seconds (1..3600, default 30); a timeout settles as its own timeout outcome.',
      },
      env: {
        type: 'object',
        description:
          'Optional environment variables; keys must match ^[A-Z_][A-Z0-9_]*$, values up to 4000 characters.',
        additionalProperties: { type: 'string', maxLength: 4000 },
      },
    },
    required: ['command'],
  },
  verdicts: {
    type: 'array',
    minItems: 1,
    maxItems: 20,
    uniqueItems: true,
    items: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,38}$' },
    description:
      'run_script only: verdict tokens the script may return in its JSON stdout; a returned verdict must be one of them. Branch on them with script_settled verdicts.',
  },
  phase: {
    type: 'string',
    enum: [...SCRIPT_PHASES],
    description:
      'run_script only; defaults to gate. gate runs before the next dispatch and suppresses it until the script settles; effect runs detached as a side effect and never gates dispatch. Moving the card out of the waiting column cancels an active gate; archiving/deleting cancels active scripts.',
  },
  comment: {
    type: 'string',
    enum: [...SCRIPT_COMMENT_MODES],
    description:
      'run_script and run_workflow; defaults to always. Post the outcome on the card always, only when the outcome is not completed (on_failure: failed, timeout or cancelled), or never.',
  },
  workflowId: {
    type: 'string',
    description:
      'Required for run_workflow: id of a published workflow definition in this organization.',
  },
  workflowVersion: {
    type: 'integer',
    minimum: 1,
    description:
      'Optional for run_workflow: published version number to pin; when omitted the active published version at fire time is recorded.',
  },
  args: {
    type: 'object',
    description:
      'Optional for run_workflow: JSON arguments merged into the workflow inputs together with the issue snapshot ({ issue, args }).',
  },
};
