import {
  type ApprovalDecisionScope,
  type ApprovalKind,
  type ApprovalOption,
  type ApprovalRule,
  ApprovalRuleSchema,
} from '@harnesys/contracts';
import type { RunRecord } from 'harnesys';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ApprovalRecord, ApprovalResumePlan } from '../../domain/approval/approval.ts';
import {
  RunConflictException,
  RunNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import { resumeDecisionOf } from '../approvals/approval-resume-plan.ts';
import {
  type ApprovalPersistDeps,
  persistFileDecision,
  persistShellDecision,
  scopePersistsRule,
} from '../approvals/persist-decision.ts';
import { recordOperationRules } from '../approvals/record-operation-rules.ts';

export interface ApprovalDecision {
  row: ApprovalRecord;
  actor: ActorRecord;
}

const DECISION_SCOPES: ReadonlySet<string> = new Set(['once', 'run', 'always']);

export function decisionScopeOf(value: unknown): ApprovalDecisionScope | undefined {
  return typeof value === 'string' && DECISION_SCOPES.has(value)
    ? (value as ApprovalDecisionScope)
    : undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decisionFromRecord(
  payload: Record<string, unknown>,
  kind: ApprovalKind | undefined,
): ApprovalOption | null {
  if (payload.approved === false) {
    return payload.blockPath === true ? 'block_path' : 'deny';
  }
  if (payload.close === true) {
    return 'close';
  }
  if (payload.approved === true) {
    const hasRule = isRecord(payload.rule) && typeof payload.rule.kind === 'string';
    return hasRule ? 'approve' : 'approve_once';
  }
  if (kind === 'spend' && typeof payload.extend === 'number') {
    return 'approve';
  }
  return kind === 'question' ? 'approve' : null;
}

export function resolveDecisionFromPayload(
  payload: unknown,
  kind?: ApprovalKind,
): ApprovalOption | null {
  if (!isRecord(payload)) {
    return kind === 'question' ? 'approve' : null;
  }
  return decisionFromRecord(payload, kind);
}

export function resumePlanForRespond(
  resolved: ApprovalOption,
  payload: unknown,
): ApprovalResumePlan {
  const scope = isRecord(payload) ? decisionScopeOf(payload.scope) : undefined;
  const extend =
    isRecord(payload) &&
    typeof payload.extend === 'number' &&
    Number.isInteger(payload.extend) &&
    payload.extend > 0
      ? payload.extend
      : undefined;
  return {
    decision: resumeDecisionOf(resolved),
    ...(extend === undefined ? {} : { extend }),
    ...(scope === undefined ? {} : { scope }),
  };
}

export function toolOperationRuleOf(toolName: string): string | undefined {
  if (toolName.startsWith('mcp__harnesys__')) {
    const inner = toolName.slice('mcp__harnesys__'.length);
    return inner.length > 0 ? `tool:${inner}` : undefined;
  }
  if (toolName.startsWith('harnesys.')) {
    const inner = toolName.slice('harnesys.'.length);
    return inner.length > 0 ? `tool:${inner}` : undefined;
  }
  return `tool:${toolName}`;
}

async function persistAlwaysToolRule(
  deps: ApprovalPersistDeps,
  runAgentId: string,
  permissionAskToolName: (() => Promise<string | undefined>) | undefined,
): Promise<void> {
  if (permissionAskToolName === undefined) {
    return;
  }
  const toolName = await permissionAskToolName();
  const operation = toolName === undefined ? undefined : toolOperationRuleOf(toolName);
  if (operation !== undefined) {
    await recordOperationRules(deps.rules, deps.orgId, {
      agentId: runAgentId,
      ops: [operation],
      decidedBy: 'web',
    });
  }
}

export async function persistRespondApprovedRule(
  deps: ApprovalPersistDeps,
  input: {
    runAgentId: string;
    payload: unknown;
    row: ApprovalRecord | null;
    permissionAskToolName?: () => Promise<string | undefined>;
  },
): Promise<void> {
  const { payload, runAgentId, row, permissionAskToolName } = input;
  if (!isRecord(payload)) {
    return;
  }
  const blockPath = payload.approved === false && payload.blockPath === true;
  if (payload.approved !== true && !blockPath) {
    return;
  }
  const parsed = ApprovalRuleSchema.safeParse(payload.rule);
  const rule: ApprovalRule | undefined = parsed.success ? parsed.data : undefined;
  const scope = decisionScopeOf(payload.scope);
  if (!scopePersistsRule(scope, rule)) {
    return;
  }
  const file = row?.kind === 'file_access' ? row.context.file : undefined;
  if (file) {
    await persistFileDecision(deps, { agentId: runAgentId, file, blockPath, rule, scope });
    return;
  }
  if (payload.approved !== true) {
    return;
  }
  const ops = row?.context.ops;
  if (!rule && ops !== undefined && ops.length > 0) {
    await recordOperationRules(deps.rules, deps.orgId, {
      agentId: runAgentId,
      ops,
      decidedBy: 'web',
    });
    return;
  }
  if (rule && rule.kind !== 'file-path') {
    await persistShellDecision(deps, { agentId: runAgentId, rule, decidedBy: 'web' });
    return;
  }
  if (scope === 'always') {
    await persistAlwaysToolRule(deps, runAgentId, permissionAskToolName);
  }
}

export function requireRunAgent(rec: RunRecord): string {
  if (!rec.agentId) {
    throw new RunConflictException('run has no agent', { runId: rec.runId });
  }
  return rec.agentId;
}

export function assertResumableApprovalRow(row: ApprovalRecord): void {
  if (row.kind === 'agent_change') {
    throw new ThreadValidationException(
      'this run is parked for a capability change decision; decide it from the approval card',
    );
  }
}

export function mapRespondRunError(runId: string, error: unknown): Error {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'unknown_run' || code === 'unknown_interrupt') {
    return new RunNotFoundException(runId);
  }
  if (code === 'already_resumed' || code === 'run_terminal' || code === 'lease_stale') {
    return new RunConflictException((error as Error).message, { runId });
  }
  if (code === 'resume_validation_failed') {
    return new ThreadValidationException((error as Error).message);
  }
  return error instanceof Error ? error : new RunConflictException('resume failed', { runId });
}
