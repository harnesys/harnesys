import {
  type ControlWorkflowRunBody,
  isTerminalWorkflowRunStatus,
  type RetryWorkflowRunBody,
  type RetryWorkflowStepBody,
  type WorkflowNodeType,
  type WorkflowRun,
  type WorkflowRunControlAction,
  type WorkflowStep,
  type WorkflowStepStatus,
} from '@harnesys/contracts';

export interface RunControlDescriptor {
  action: WorkflowRunControlAction;
  label: string;
  enabled: boolean;
  disabledReason?: string;
  destructive: boolean;
  requiresConfirm: boolean;
  confirmTitle?: string;
  confirmDescription?: string;
}

export interface StepActionDescriptor {
  enabled: boolean;
  disabledReason?: string;
  destructive: boolean;
  requiresConfirm: boolean;
}

export interface StepActionsAvailability {
  retry: StepActionDescriptor;
  restart: StepActionDescriptor;
  retryWithInput: StepActionDescriptor;
}

export type {
  RunActionErrorInfo,
  RunActionErrorKind,
} from './run-errors';
export {
  classifyRunActionError,
  errorCodeOf,
  errorStatusOf,
  isConfirmationRequiredError,
  isForbiddenError,
  isNotFoundError,
  isPolicyDeniedError,
} from './run-errors';

export type RetryRunAvailability = StepActionDescriptor;

function disabled(reason: string): {
  enabled: false;
  disabledReason: string;
  destructive: false;
  requiresConfirm: false;
} {
  return { enabled: false, disabledReason: reason, destructive: false, requiresConfirm: false };
}

const ENABLED = { enabled: true, destructive: false, requiresConfirm: false } as const;

function controlDescriptor(
  action: WorkflowRunControlAction,
  label: string,
  state: { enabled: boolean; disabledReason?: string },
  extra: Partial<RunControlDescriptor> = {},
): RunControlDescriptor {
  const descriptor: RunControlDescriptor = {
    action,
    label,
    enabled: state.enabled,
    destructive: extra.destructive ?? false,
    requiresConfirm: extra.requiresConfirm ?? false,
  };
  if (state.disabledReason !== undefined) {
    descriptor.disabledReason = state.disabledReason;
  }
  if (extra.confirmTitle !== undefined) {
    descriptor.confirmTitle = extra.confirmTitle;
  }
  if (extra.confirmDescription !== undefined) {
    descriptor.confirmDescription = extra.confirmDescription;
  }
  return descriptor;
}

function pauseState(run: WorkflowRun): { enabled: boolean; disabledReason?: string } {
  if (run.status === 'paused') {
    return disabled('Run is already paused');
  }
  if (
    run.status === 'queued' ||
    run.status === 'running' ||
    run.status === 'waiting' ||
    run.status === 'waiting_capacity'
  ) {
    return ENABLED;
  }
  return disabled('Only an active run can be paused');
}

function resumeState(run: WorkflowRun): { enabled: boolean; disabledReason?: string } {
  return run.status === 'paused' ? ENABLED : disabled('Run is not paused');
}

function softStopState(run: WorkflowRun): { enabled: boolean; disabledReason?: string } {
  if (run.status === 'running') {
    return ENABLED;
  }
  if (isTerminalWorkflowRunStatus(run.status)) {
    return disabled('Run has already settled');
  }
  return disabled('Stop after current steps is only available while the run is running');
}

export function runControlDescriptors(run: WorkflowRun | null): RunControlDescriptor[] {
  if (run === null) {
    return [
      controlDescriptor('pause', 'Pause', disabled('Run is not loaded')),
      controlDescriptor('resume', 'Resume', disabled('Run is not loaded')),
      controlDescriptor('soft-stop', 'Soft stop', disabled('Run is not loaded')),
      controlDescriptor('stop', 'Stop', disabled('Run is not loaded'), {
        destructive: true,
        requiresConfirm: true,
      }),
      controlDescriptor('cancel', 'Cancel', disabled('Run is not loaded'), {
        destructive: true,
        requiresConfirm: true,
      }),
    ];
  }
  const locked = isTerminalWorkflowRunStatus(run.status);
  const stopDisabled: { enabled: boolean; disabledReason?: string } = locked
    ? disabled('Run has already settled')
    : ENABLED;
  return [
    controlDescriptor('pause', 'Pause', pauseState(run)),
    controlDescriptor('resume', 'Resume', resumeState(run)),
    controlDescriptor('soft-stop', 'Stop after current steps', softStopState(run)),
    controlDescriptor('stop', 'Stop', stopDisabled, {
      destructive: true,
      requiresConfirm: true,
      confirmTitle: 'Stop this run?',
      confirmDescription:
        'Stops the run immediately. Active steps, waits and pending human tasks are cancelled; completed steps keep their recorded results. The stop reason is recorded as user-stop.',
    }),
    controlDescriptor('cancel', 'Cancel', stopDisabled, {
      destructive: true,
      requiresConfirm: true,
      confirmTitle: 'Cancel this run?',
      confirmDescription:
        'Cancels the run immediately. Active steps, waits and pending human tasks are cancelled and active attempts are aborted; the stop reason is recorded as user-cancel.',
    }),
  ];
}

export function controlDescriptorFor(
  run: WorkflowRun | null,
  action: WorkflowRunControlAction,
): RunControlDescriptor | undefined {
  return runControlDescriptors(run).find((descriptor) => descriptor.action === action);
}

export function buildControlBody(
  action: WorkflowRunControlAction,
  reason?: string,
): ControlWorkflowRunBody {
  const trimmed = reason?.trim() ?? '';
  return trimmed.length > 0 ? { action, reason: trimmed } : { action };
}

const TERMINAL_STEP_STATUSES: ReadonlySet<WorkflowStepStatus> = new Set([
  'ok',
  'failed',
  'skipped',
  'cancelled',
  'indeterminate',
]);
const RETRYABLE_STEP_STATUSES: ReadonlySet<WorkflowStepStatus> = new Set([
  'failed',
  'cancelled',
  'indeterminate',
]);
const LIVE_STEP_STATUSES: ReadonlySet<WorkflowStepStatus> = new Set([
  'running',
  'waiting',
  'waiting_capacity',
]);

function isRestartableNode(nodeType: WorkflowNodeType | undefined): boolean {
  if (nodeType === undefined) {
    return true;
  }
  return (
    nodeType === 'agent' ||
    nodeType === 'script' ||
    nodeType === 'transform' ||
    nodeType === 'human'
  );
}

export function stepActionsAvailability(
  step: WorkflowStep | null | undefined,
  nodeType?: WorkflowNodeType,
): StepActionsAvailability {
  if (step === null || step === undefined) {
    const missing: StepActionDescriptor = disabled('Select a step to act on it');
    return { retry: missing, restart: missing, retryWithInput: missing };
  }
  const retry: StepActionDescriptor = RETRYABLE_STEP_STATUSES.has(step.status)
    ? { enabled: true, destructive: false, requiresConfirm: false }
    : disabled(`Step status "${step.status}" cannot be retried`);
  const restart: StepActionDescriptor =
    LIVE_STEP_STATUSES.has(step.status) && isRestartableNode(nodeType)
      ? {
          enabled: true,
          destructive: true,
          requiresConfirm: true,
        }
      : disabled(
          LIVE_STEP_STATUSES.has(step.status)
            ? `Restart is not supported for ${nodeType ?? 'this'} steps`
            : `Step status "${step.status}" is not active`,
        );
  const retryWithInput: StepActionDescriptor =
    TERMINAL_STEP_STATUSES.has(step.status) || step.status === 'queued'
      ? { enabled: true, destructive: false, requiresConfirm: false }
      : disabled('Wait until the current attempt reaches a safe point');
  return { retry, restart, retryWithInput };
}

export function retryRunAvailability(run: WorkflowRun | null): RetryRunAvailability {
  if (run === null) {
    return disabled('Run is not loaded');
  }
  if (run.status === 'failed' || run.status === 'cancelled' || run.status === 'timeout') {
    return { enabled: true, destructive: false, requiresConfirm: false };
  }
  if (run.status === 'completed') {
    return disabled('Run completed successfully; start a new run to execute again');
  }
  return disabled('Wait for the run to settle before retrying it');
}

export function buildRetryRunBody(input?: {
  stepPathKey?: string;
  input?: unknown;
  idempotencyKey?: string;
  reason?: string;
}): RetryWorkflowRunBody {
  const body: RetryWorkflowRunBody = {};
  if (input?.stepPathKey !== undefined) {
    body.stepPathKey = input.stepPathKey;
  }
  if (input?.input !== undefined) {
    body.input = input.input;
  }
  if (input?.idempotencyKey !== undefined) {
    body.idempotencyKey = input.idempotencyKey;
  }
  const reason = input?.reason?.trim();
  if (reason !== undefined && reason.length > 0) {
    body.reason = reason;
  }
  return body;
}

export function buildStepRetryBody(
  kind: 'retry' | 'restart' | 'retry-with-input',
  options: { input?: unknown; idempotencyKey?: string; reason?: string } = {},
): RetryWorkflowStepBody {
  const body: RetryWorkflowStepBody = {};
  if (kind === 'restart') {
    body.restart = true;
  }
  if (kind === 'retry-with-input' || options.input !== undefined) {
    if (options.input !== undefined) {
      body.input = options.input;
    }
    if (options.idempotencyKey !== undefined) {
      body.idempotencyKey = options.idempotencyKey;
    }
  }
  const reason = options.reason?.trim();
  if (reason !== undefined && reason.length > 0) {
    body.reason = reason;
  }
  return body;
}

export function canAmendRun(run: WorkflowRun | null): { enabled: boolean; reason?: string } {
  if (run === null) {
    return disabled('Run is not loaded');
  }
  if (isTerminalWorkflowRunStatus(run.status)) {
    return disabled('Run has settled; create a new run or publish a new version');
  }
  return ENABLED;
}

export function makeIdempotencyKey(
  prefix: string,
  now: number = Date.now(),
  random: number = Math.random(),
): string {
  const randomPart = Math.floor(random * 0xffffffff)
    .toString(36)
    .padStart(6, '0');
  return `ui-${prefix}-${now.toString(36)}-${randomPart}`.slice(0, 200);
}
