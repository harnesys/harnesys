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
      'Required for run_script and run_workflow: lowercase slug identifying this action step; matching script_settled or workflow_settled triggers reference it.',
  },
  script: {
    type: 'object',
    description:
      'Required for run_script: runs in the card workspace with the board-script JSON document on stdin (kind, step, phase, org/board/issue context, workspace, firedAt and the issue snapshot; it does not repeat the script command or args). With declared verdicts, stdout must be a single JSON object whose verdict matches one of them (invalid or missing output settles failed). Exit 0 settles completed, non-zero failed, a timeout settles timeout (separately from failed), and a stopped script settles cancelled.',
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
      'run_script and run_workflow: verdict tokens declared on the action; for run_script the JSON stdout verdict must match one of them, for run_workflow the workflow output verdict must be one of them. Branch on them with script_settled/workflow_settled verdicts.',
  },
  phase: {
    type: 'string',
    enum: [...SCRIPT_PHASES],
    description:
      'run_script and run_workflow; phase=gate (default) runs before the next dispatch and suppresses it until the action settles (a running gate or unhandled settlement blocks every dispatch path); phase=effect runs detached as a side effect and never gates dispatch. Moving the card out of the waiting column cancels an active gate; archiving/deleting cancels active scripts; restart recovery replays interrupted settlements through script_settled.',
  },
  comment: {
    type: 'string',
    enum: [...SCRIPT_COMMENT_MODES],
    description:
      'run_script and run_workflow; defaults to always. Post the outcome on the card always, on_failure posts unless the outcome is completed (failed, timeout or cancelled), or never.',
  },
  workflowId: {
    type: 'string',
    description:
      'Required for run_workflow: id of a published workflow in this organization; starts it with inputs { issue, args } and settles a workflow_settled branch by outcome/verdict.',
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
