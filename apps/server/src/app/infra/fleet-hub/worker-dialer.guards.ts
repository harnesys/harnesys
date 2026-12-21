import { type TaskEnvelope, TaskEnvelopeSchema } from '@harnesys/contracts';

export function isRunPlaceCommand(
  value: unknown,
): value is { type: 'RUN_PLACE'; envelope: TaskEnvelope } {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record.type !== 'RUN_PLACE') {
    return false;
  }
  const parsed = TaskEnvelopeSchema.safeParse(record.envelope);
  if (!parsed.success) {
    return false;
  }
  (record as { envelope: TaskEnvelope }).envelope = parsed.data;
  return true;
}

export function isWorkCancelCommand(
  value: unknown,
): value is { type: 'WORK_CANCEL'; runId: string; reason?: string } {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'WORK_CANCEL' &&
    typeof record.runId === 'string' &&
    (record.reason === undefined || typeof record.reason === 'string')
  );
}

export function isWorkScriptRunCommand(value: unknown): value is {
  type: 'WORK_SCRIPT_RUN';
  scriptId: string;
  command: string;
  args?: string[];
  shell?: 'bash' | 'zsh' | 'sh' | 'powershell';
  cwd: string;
  env?: Record<string, string>;
  stdin?: string;
  timeoutMs?: number;
  captureLimitChars?: number;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'WORK_SCRIPT_RUN' &&
    typeof record.scriptId === 'string' &&
    record.scriptId.length > 0 &&
    typeof record.command === 'string' &&
    record.command.length > 0 &&
    typeof record.cwd === 'string' &&
    record.cwd.length > 0 &&
    (record.args === undefined ||
      (Array.isArray(record.args) && record.args.every((item) => typeof item === 'string'))) &&
    (record.shell === undefined ||
      record.shell === 'bash' ||
      record.shell === 'zsh' ||
      record.shell === 'sh' ||
      record.shell === 'powershell') &&
    (record.env === undefined ||
      (record.env !== null &&
        typeof record.env === 'object' &&
        !Array.isArray(record.env) &&
        Object.values(record.env as Record<string, unknown>).every(
          (v) => typeof v === 'string',
        ))) &&
    (record.stdin === undefined || typeof record.stdin === 'string') &&
    (record.timeoutMs === undefined ||
      (typeof record.timeoutMs === 'number' &&
        Number.isFinite(record.timeoutMs) &&
        record.timeoutMs > 0)) &&
    (record.captureLimitChars === undefined ||
      (typeof record.captureLimitChars === 'number' &&
        Number.isInteger(record.captureLimitChars) &&
        record.captureLimitChars > 0))
  );
}

export function isWorkScriptCancelCommand(value: unknown): value is {
  type: 'WORK_SCRIPT_CANCEL';
  scriptId: string;
  reason?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'WORK_SCRIPT_CANCEL' &&
    typeof record.scriptId === 'string' &&
    record.scriptId.length > 0 &&
    (record.reason === undefined || typeof record.reason === 'string')
  );
}

export function isWorkAskResumeCommand(value: unknown): value is {
  type: 'WORK_ASK_RESUME';
  runId: string;
  askId: string;
  action: 'respond' | 'reject';
  payload?: unknown;
  note?: string;
  clientEventId?: string;
  threadId?: string;
  relayLastSeq?: number;
  leaseEpoch?: number;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'WORK_ASK_RESUME' &&
    typeof record.runId === 'string' &&
    typeof record.askId === 'string' &&
    (record.action === 'respond' || record.action === 'reject') &&
    (record.note === undefined || typeof record.note === 'string') &&
    (record.clientEventId === undefined || typeof record.clientEventId === 'string') &&
    (record.threadId === undefined || typeof record.threadId === 'string') &&
    (record.relayLastSeq === undefined || typeof record.relayLastSeq === 'number') &&
    (record.leaseEpoch === undefined || typeof record.leaseEpoch === 'number')
  );
}

export function isApprovalResumeCommand(value: unknown): value is {
  type: 'APPROVAL_RESUME';
  approvalId: string;
  runId: string;
  interruptId: string;
  decision: 'approve' | 'approve_once' | 'deny' | 'close';
  extend?: number;
  scope?: 'once' | 'run' | 'always';
  note?: string;
} {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'APPROVAL_RESUME' &&
    typeof record.approvalId === 'string' &&
    typeof record.runId === 'string' &&
    typeof record.interruptId === 'string' &&
    (record.decision === 'approve' ||
      record.decision === 'approve_once' ||
      record.decision === 'deny' ||
      record.decision === 'close') &&
    (record.extend === undefined || typeof record.extend === 'number') &&
    (record.scope === undefined ||
      record.scope === 'once' ||
      record.scope === 'run' ||
      record.scope === 'always') &&
    (record.note === undefined || typeof record.note === 'string')
  );
}

export {
  isSourceAttachCommand,
  isSourceCancelCommand,
  isSourceMaterializeCommand,
  isSourceOperationHeartbeatCommand,
  isSourceRefreshCommand,
  isSourceRelocateCommand,
  isSourceRemoveCommand,
  isSourceRepoStateCommand,
  isSourceSwitchBranchCommand,
  isSourceWorktreeCreateCommand,
  isSourceWorktreeRemoveCommand,
} from './worker-dialer.source-guards.ts';

export function isNodeRemovedCommand(
  value: unknown,
): value is { type: 'NODE_REMOVED'; orgId: string } {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.type === 'NODE_REMOVED' && typeof record.orgId === 'string';
}

export function isOrgDeletedCommand(
  value: unknown,
): value is { type: 'ORG_DELETED'; orgId: string } {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record.type === 'ORG_DELETED' && typeof record.orgId === 'string';
}
