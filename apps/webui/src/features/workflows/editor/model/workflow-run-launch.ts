import type { StartWorkflowRunBody, WorkflowPreflightResponse } from '@harnesys/contracts';

export const WORKFLOW_RUN_CONFIRM_REQUIRED_MESSAGE = 'Confirm the run before starting.';

export type WorkflowStartErrorKind =
  | 'confirmation_required'
  | 'policy_denied'
  | 'forbidden'
  | 'validation'
  | 'conflict'
  | 'other';

export interface WorkflowStartErrorInfo {
  kind: WorkflowStartErrorKind;
  status: number | null;
  code: string | null;
  title: string;
  description: string;
  requiresReconfirmation: boolean;
}

export type WorkflowStartDecision =
  | { ok: true; body: StartWorkflowRunBody }
  | { ok: false; error: string };

/**
 * Confirmation is required until the server preflight explicitly says otherwise.
 * A run rejected with `confirmation_required` forces confirmation on even if the
 * cached preflight response said it was not needed.
 */
export function workflowRunRequiresConfirmation(
  preflight: Pick<WorkflowPreflightResponse, 'confirmationRequired'> | undefined,
  forced = false,
): boolean {
  if (forced) {
    return true;
  }
  return preflight?.confirmationRequired ?? true;
}

/**
 * Builds the `startWorkflowRun` body. `confirm: true` is only attached after an
 * explicit user confirmation; without confirmation the request is not built.
 */
export function buildWorkflowStartBody(input: {
  workflowId: string;
  versionId?: string;
  inputs: Record<string, unknown>;
  confirmed: boolean;
  requiresConfirmation: boolean;
  idempotencyKey?: string;
}): WorkflowStartDecision {
  if (input.requiresConfirmation && !input.confirmed) {
    return { ok: false, error: WORKFLOW_RUN_CONFIRM_REQUIRED_MESSAGE };
  }
  const confirmed = input.requiresConfirmation && input.confirmed;
  const body: StartWorkflowRunBody = {
    workflowId: input.workflowId,
    ...(input.versionId === undefined ? {} : { versionId: input.versionId }),
    inputs: input.inputs,
    origin: 'ui',
    ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    ...(confirmed ? { confirm: true } : {}),
  };
  return { ok: true, body };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readStatus(error: unknown): number | null {
  const record = asRecord(error);
  if (record === null) {
    return null;
  }
  const status = record.status ?? record.statusCode;
  return typeof status === 'number' && Number.isInteger(status) ? status : null;
}

function readErrorCode(error: unknown): string | null {
  const record = asRecord(error);
  if (record === null) {
    return null;
  }
  const body = asRecord(record.body);
  const details = asRecord(body?.details);
  const nestedDetails = asRecord(record.details);
  return (
    readString(body?.errorCode) ??
    readString(details?.code) ??
    readString(record.errorCode) ??
    readString(nestedDetails?.code) ??
    null
  );
}

function readErrorMessage(error: unknown): string {
  const record = asRecord(error);
  const body = asRecord(record?.body);
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  return (
    readString(record?.message) ??
    readString(body?.message) ??
    readString(record?.error) ??
    'Could not start workflow run'
  );
}

export function classifyWorkflowStartError(error: unknown): WorkflowStartErrorInfo {
  const status = readStatus(error);
  const code = readErrorCode(error);
  const message = readErrorMessage(error);
  if (code === 'confirmation_required' || (status === 409 && /confirm/i.test(message))) {
    return {
      kind: 'confirmation_required',
      status,
      code: code ?? 'confirmation_required',
      title: 'Confirmation required',
      description:
        'This run needs explicit confirmation before it can start. Review the preflight plan, confirm the run and start it again.',
      requiresReconfirmation: true,
    };
  }
  if (
    code === 'policy_denied' ||
    (status === 403 && /workflows (are|is) disabled/i.test(message))
  ) {
    return {
      kind: 'policy_denied',
      status,
      code: code ?? 'policy_denied',
      title: 'Workflow runs are disabled',
      description:
        'Workflow runs are disabled for this organization or you do not have permission to start them.',
      requiresReconfirmation: false,
    };
  }
  if (status === 403) {
    return {
      kind: 'forbidden',
      status,
      code,
      title: 'Not allowed',
      description:
        message.length > 0 && message !== 'Forbidden'
          ? message
          : 'You do not have permission to start workflow runs.',
      requiresReconfirmation: false,
    };
  }
  if (status === 400 || status === 422) {
    return {
      kind: 'validation',
      status,
      code,
      title: 'Run rejected',
      description: message,
      requiresReconfirmation: false,
    };
  }
  if (status === 409) {
    return {
      kind: 'conflict',
      status,
      code,
      title: 'Conflict',
      description: message,
      requiresReconfirmation: false,
    };
  }
  return {
    kind: 'other',
    status,
    code,
    title: 'Run failed',
    description: message,
    requiresReconfirmation: false,
  };
}
