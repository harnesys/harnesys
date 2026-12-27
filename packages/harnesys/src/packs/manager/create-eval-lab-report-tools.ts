import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  EvalLabGetTrialTraceInput,
  EvalLabGradeTrialInput,
  EvalLabSetVerdictInput,
  EvalLabToolsPort,
} from '../../ports/eval-lab-tools.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  descriptionOf,
  evalActionSideEffect,
  hasAction,
  invalidActionError,
  requireField,
  requireTwoFields,
} from './create-eval-lab-tool-shared.ts';
import { runToolGuard } from './manager-tool-guard.ts';

export const EVAL_TRIAL_ACTIONS = ['retry', 'trace', 'grade', 'set_verdict'] as const;
export const EVAL_TRIAL_READ_ACTIONS = ['trace'] as const;
export type EvalTrialAction = (typeof EVAL_TRIAL_ACTIONS)[number];

interface EvalTrialToolInput {
  action?: unknown;
  benchId?: string;
  trialId?: string;
  maxEvents?: number;
  outcome?: string;
  winnerParticipantId?: string;
  notes?: string;
}

async function executeTrialRetry(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalTrialToolInput,
): Promise<unknown> {
  const ids = requireTwoFields(
    input as Record<string, unknown>,
    'benchId',
    'trialId',
    'eval_trial action "retry"',
  );
  if ('error' in ids) {
    return ids;
  }
  return await evalLab.retryTrial(scope, {
    benchId: ids.first,
    trialId: ids.second,
  });
}

async function executeTrialTrace(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalTrialToolInput,
): Promise<unknown> {
  const benchId = requireField(
    input as Record<string, unknown>,
    'benchId',
    'eval_trial action "trace"',
  );
  if (typeof benchId !== 'string') {
    return benchId;
  }
  const trialId = requireField(
    input as Record<string, unknown>,
    'trialId',
    'eval_trial action "trace"',
  );
  if (typeof trialId !== 'string') {
    return trialId;
  }
  const traceInput = input as Partial<EvalLabGetTrialTraceInput>;
  return await evalLab.getTrialTrace(scope, {
    benchId,
    trialId,
    ...(traceInput.maxEvents === undefined ? {} : { maxEvents: traceInput.maxEvents }),
  });
}

async function executeTrialGrade(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalTrialToolInput,
): Promise<unknown> {
  const benchId = requireField(
    input as Record<string, unknown>,
    'benchId',
    'eval_trial action "grade"',
  );
  if (typeof benchId !== 'string') {
    return benchId;
  }
  const gradeInput = input as Partial<EvalLabGradeTrialInput>;
  return await evalLab.gradeTrial(scope, {
    benchId,
    ...(gradeInput.trialId === undefined ? {} : { trialId: gradeInput.trialId }),
  });
}

async function executeTrialSetVerdict(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  input: EvalTrialToolInput,
): Promise<unknown> {
  const benchId = requireField(
    input as Record<string, unknown>,
    'benchId',
    'eval_trial action "set_verdict"',
  );
  if (typeof benchId !== 'string') {
    return benchId;
  }
  const verdictInput = input as Partial<EvalLabSetVerdictInput>;
  if (typeof verdictInput.outcome !== 'string') {
    return {
      error: 'benchId and outcome are required for eval_trial action "set_verdict"',
    };
  }
  return await evalLab.setVerdict(scope, {
    benchId,
    outcome: verdictInput.outcome,
    ...(verdictInput.winnerParticipantId === undefined
      ? {}
      : { winnerParticipantId: verdictInput.winnerParticipantId }),
    ...(verdictInput.notes === undefined ? {} : { notes: verdictInput.notes }),
  });
}

async function executeTrial(
  evalLab: EvalLabToolsPort,
  scope: CapabilityScope,
  raw: unknown,
): Promise<unknown> {
  const input = (raw ?? {}) as EvalTrialToolInput;
  const action = input.action;
  if (!hasAction(EVAL_TRIAL_ACTIONS, action)) {
    throw new Error(
      invalidActionError(
        EVAL_TRIAL_ACTIONS,
        action,
        'Use "retry"/"grade"/"set_verdict" to change trial or verdict state, or "trace" to inspect one trial.',
      ),
    );
  }
  if (action === 'retry') {
    return await executeTrialRetry(evalLab, scope, input);
  }
  if (action === 'trace') {
    return await executeTrialTrace(evalLab, scope, input);
  }
  if (action === 'grade') {
    return await executeTrialGrade(evalLab, scope, input);
  }
  return await executeTrialSetVerdict(evalLab, scope, input);
}

export function createEvalLabReportTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  const scope = resolveScope;
  return [
    tool('eval_trial', {
      ...evalActionSideEffect(EVAL_TRIAL_READ_ACTIONS),
      group: 'manager',
      description: descriptionOf('eval_trial'),
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...EVAL_TRIAL_ACTIONS],
            description:
              'retry = retry one settled trial (write, benchId/trialId); trace = inspect one trial timeline and scores (read, benchId/trialId/maxEvents); grade = run automatic graders for one or all trials (write, benchId/trialId?); set_verdict = record experiment verdict (write, benchId/outcome/winnerParticipantId?/notes?).',
          },
          benchId: {
            type: 'string',
            description: 'Experiment id from eval_experiment action "list" or "create".',
          },
          trialId: {
            type: 'string',
            description:
              'retry/trace/grade: trial id from eval_experiment action "get" with includeTrials.',
          },
          maxEvents: {
            type: 'number',
            description: 'trace: max normalized events (20-100).',
          },
          outcome: {
            type: 'string',
            enum: ['pending', 'winner', 'tie', 'inconclusive'],
            description: 'set_verdict: experiment outcome.',
          },
          winnerParticipantId: {
            type: 'string',
            description: 'set_verdict: required when outcome is winner.',
          },
          notes: { type: 'string', description: 'set_verdict: optional notes.' },
        },
        required: ['action'],
      },
      execute: (raw) => runToolGuard(async () => await executeTrial(evalLab, scope(), raw)),
    }),
  ];
}
