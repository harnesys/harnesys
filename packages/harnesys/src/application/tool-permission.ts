import { SANDBOX_DENY_PREFIX } from '../constants.ts';
import { AskUserInterrupt } from '../domain/errors.ts';
import type { JsonSchema } from '../domain/json-schema.ts';
import type { ToolAskSubject } from '../domain/tool-subject.ts';
import type { AutoModeDecision, AutoModePort } from '../ports/auto-mode.ts';
import type { PermissionGrantsPort } from '../ports/permission-grants-port.ts';
import type { HookEmitCtx } from './hooks/emit-hook.ts';
import { emitHook, hookBlockedReason } from './hooks/emit-hook.ts';
import {
  isGranted,
  loadRunOpGrant,
  recordDenied,
  recordGranted,
  recordRunOpGrant,
  toolCallGrantHash,
} from './tool-approve-checkpoint.ts';
import type { ToolCallResult } from './tool-call.ts';
import { buildToolMessage, type ToolMessage } from './tool-message.ts';

export { SANDBOX_DENY_PREFIX };
export interface PermissionGateCall {
  name: string;
  args: unknown;
  id: string;
}
export interface PermissionGateContext {
  nodeExecutionId: string;
  resumePayload?: unknown;
  resumeInterruptId?: string;
  resumeNote?: string;
  resumeRejected?: boolean;
  state: Record<string, unknown>;
  nodeId: string;
  headless?: boolean;
  hooks?: HookEmitCtx;
  agentId?: string;
  permissionGrants?: PermissionGrantsPort;
  autoMode?: AutoModePort;
}
export interface PermissionGateDone {
  result: ToolCallResult;
  message: ToolMessage;
}
export interface PermissionGatePass {
  approvalNote?: string;
}
export type PermissionGateOutcome = PermissionGateDone | PermissionGatePass;
export function isPermissionGateDone(
  outcome: PermissionGateOutcome,
): outcome is PermissionGateDone {
  return 'result' in outcome;
}
export const PERMISSION_RESUME_SCHEMA = {
  type: 'object',
  properties: { approved: { type: 'boolean' } },
  required: ['approved'],
} as JsonSchema;
export const PERMISSION_RESUME_SCOPE_SCHEMA = {
  type: 'object',
  properties: {
    approved: { type: 'boolean' },
    scope: { type: 'string', enum: ['once', 'run', 'always'] },
  },
  required: ['approved'],
} as JsonSchema;
export type PermissionResumeScope = 'once' | 'run' | 'always';
export function permissionResumeMatches(ctx: PermissionGateContext, idx: number): boolean {
  return ctx.resumeInterruptId === `perm/${ctx.nodeExecutionId}/${idx}`;
}
export function isPermissionResumeId(ctx: PermissionGateContext): boolean {
  return typeof ctx.resumeInterruptId === 'string' && ctx.resumeInterruptId.startsWith('perm/');
}
export function resumeApproved(ctx: PermissionGateContext): boolean | null {
  const payload = ctx.resumePayload;
  if (payload === null || typeof payload !== 'object') {
    return null;
  }
  const approved = (
    payload as {
      approved?: unknown;
    }
  ).approved;
  return typeof approved === 'boolean' ? approved : null;
}
export function resumeScope(ctx: PermissionGateContext): PermissionResumeScope | undefined {
  const payload = ctx.resumePayload;
  if (payload === null || typeof payload !== 'object') {
    return undefined;
  }
  const scope = (
    payload as {
      scope?: unknown;
    }
  ).scope;
  return scope === 'once' || scope === 'run' || scope === 'always' ? scope : undefined;
}
export type SandboxDenyKind = 'permission' | 'approval' | 'user input';
export function sandboxDenyText(tool: string, what: SandboxDenyKind): string {
  return `${SANDBOX_DENY_PREFIX}${tool} requires ${what}, no interactive user here; parent must provide, pre-approve, or do it itself`;
}
export function sandboxSharedStateDenyText(tool: string): string {
  return `${SANDBOX_DENY_PREFIX}${tool} writes state shared with the parent thread or project; the parent must do it itself`;
}
export function permissionAskPrompt(
  callName: string,
  operation: string | undefined,
  subject: ToolAskSubject | undefined,
): string {
  const file = subject?.file;
  if (file !== undefined) {
    const path = file.path.trim();
    return path.length > 0 ? `allow ${file.action} ${path}?` : `allow ${file.action}?`;
  }
  const host = subject?.network?.host.trim();
  if (host !== undefined && host.length > 0) {
    return `allow network ${host}?`;
  }
  const op = operation?.trim();
  if (op !== undefined && op.length > 0) {
    return `allow ${op}?`;
  }
  const name = callName.trim();
  return name.length > 0 ? `allow ${name}?` : 'allow this tool call?';
}
export function throwPermissionAsk(
  call: PermissionGateCall,
  ctx: PermissionGateContext,
  idx: number,
  operation: string | undefined,
  subject?: ToolAskSubject,
): never {
  throw new AskUserInterrupt({
    prompt: permissionAskPrompt(call.name, operation, subject),
    source: 'permission',
    tool: {
      name: call.name,
      input: call.args,
      toolCallId: call.id,
      subject,
      ...(operation !== undefined ? { operation } : {}),
    },
    interruptId: `perm/${ctx.nodeExecutionId}/${idx}`,
    resumeSchema: ctx.headless ? PERMISSION_RESUME_SCOPE_SCHEMA : PERMISSION_RESUME_SCHEMA,
  });
}
function payloadReasonOf(payload: unknown): string | undefined {
  if (payload === null || typeof payload !== 'object') {
    return undefined;
  }
  const rec = payload as {
    reason?: unknown;
    note?: unknown;
  };
  for (const candidate of [rec.reason, rec.note]) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return candidate.trim();
    }
  }
  return undefined;
}
export function skippedGateResult(
  call: PermissionGateCall,
  ctx: PermissionGateContext,
): PermissionGateDone {
  const base = isPermissionResumeId(ctx) ? 'denied by user' : 'rejected by user';
  const note =
    typeof ctx.resumeNote === 'string' && ctx.resumeNote !== ''
      ? ctx.resumeNote
      : payloadReasonOf(ctx.resumePayload);
  const content = note !== undefined ? `${base}: ${note}` : base;
  return {
    result: { id: call.id, name: call.name, result: content, isError: false, skipped: true },
    message: buildToolMessage({ toolCallId: call.id, name: call.name, content }),
  };
}
export function approvalNoteText(
  operation: string | undefined,
  subject: ToolAskSubject | undefined,
  scope: PermissionResumeScope | undefined,
): string {
  const target = approvalTargetOf(subject, operation);
  const scopePart = scope === undefined ? '' : ` · scope: ${scope}`;
  return target === undefined
    ? `approved by user${scopePart}`
    : `approved by user: ${target}${scopePart}`;
}
function approvalTargetOf(
  subject: ToolAskSubject | undefined,
  operation: string | undefined,
): string | undefined {
  if (subject?.file !== undefined) {
    return `${subject.file.action} ${subject.file.path}`;
  }
  if (subject?.network !== undefined) {
    return `network ${subject.network.host}`;
  }
  return operation;
}

function runGrantKeyOf(
  operation: string | undefined,
  subject: ToolAskSubject | undefined,
): string | undefined {
  if (subject?.file !== undefined) {
    return `file:${subject.file.action}:${subject.file.path}`;
  }
  if (subject?.network !== undefined) {
    return `net:${subject.network.host}`;
  }
  return operation;
}

export async function applyPermissionGate(input: {
  call: PermissionGateCall;
  ctx: PermissionGateContext;
  idx: number;
  operation: string | undefined;
  subject?: ToolAskSubject;
  requireExactGrant?: boolean;
}): Promise<PermissionGateOutcome> {
  const { call, ctx, idx, operation, requireExactGrant = false } = input;
  const grantHash = toolCallGrantHash(call.name, call.args);
  const runGrantKey = runGrantKeyOf(operation, input.subject);
  if (isGranted(ctx.state, ctx.nodeId, call.id, grantHash, requireExactGrant)) {
    return {};
  }
  if (!requireExactGrant && runGrantKey !== undefined && loadRunOpGrant(ctx.state, runGrantKey)) {
    return {};
  }
  if (!requireExactGrant && operation !== undefined && ctx.permissionGrants !== undefined) {
    const durable = await ctx.permissionGrants.granted(ctx.agentId ?? '', operation);
    if (durable) {
      if (permissionResumeMatches(ctx, idx)) {
        ctx.resumePayload = undefined;
      }
      recordGranted(ctx.state, ctx.nodeId, call.id, grantHash);
      return {};
    }
  }
  const approved = resumeApproved(ctx);
  const resumeMatches = permissionResumeMatches(ctx, idx);
  if (resumeMatches && ctx.resumeRejected === true) {
    const skipped = skippedGateResult(call, ctx);
    ctx.resumePayload = undefined;
    return skipped;
  }
  if (resumeMatches && approved !== null) {
    const scope = resumeScope(ctx);
    if (!approved) {
      const skipped = skippedGateResult(call, ctx);
      ctx.resumePayload = undefined;
      return skipped;
    }
    ctx.resumePayload = undefined;
    recordGranted(ctx.state, ctx.nodeId, call.id, grantHash);
    if (runGrantKey !== undefined && scope !== 'once') {
      recordRunOpGrant(ctx.state, runGrantKey);
    }
    return { approvalNote: approvalNoteText(operation, input.subject, scope) };
  }
  if (!ctx.headless) {
    const request = await emitHook(ctx.hooks, 'PermissionRequest', {
      tool_name: call.name,
      tool_input: call.args,
      tool_use_id: call.id,
    });
    const blocked = hookBlockedReason(request);
    if (blocked !== undefined) {
      recordDenied(ctx.state, call.id, { tool: call.name, reason: blocked });
      return {
        result: { id: call.id, name: call.name, result: blocked, isError: true },
        message: buildToolMessage({ toolCallId: call.id, name: call.name, content: blocked }),
      };
    }
  }
  const autoModeDecision = await assessAutoMode(ctx, call, operation, input.subject);
  if (autoModeDecision?.verdict === 'allow') {
    recordGranted(ctx.state, ctx.nodeId, call.id, grantHash);
    const reason = autoModeDecision.reason?.trim();
    return {
      approvalNote:
        reason !== undefined && reason !== ''
          ? `approved by auto mode: ${reason}`
          : 'approved by auto mode',
    };
  }
  if (autoModeDecision?.verdict === 'deny') {
    const detail = autoModeDecision.reason?.trim();
    const content =
      detail !== undefined && detail !== ''
        ? `blocked by auto mode: ${detail}`
        : 'blocked by auto mode';
    recordDenied(ctx.state, call.id, { tool: call.name, reason: content });
    return {
      result: { id: call.id, name: call.name, result: content, isError: true },
      message: buildToolMessage({ toolCallId: call.id, name: call.name, content }),
    };
  }
  throwPermissionAsk(call, ctx, idx, operation, input.subject);
}

async function assessAutoMode(
  ctx: PermissionGateContext,
  call: PermissionGateCall,
  operation: string | undefined,
  subject: ToolAskSubject | undefined,
): Promise<AutoModeDecision | undefined> {
  if (ctx.autoMode === undefined) {
    return undefined;
  }
  try {
    return await ctx.autoMode.assess({
      agentId: ctx.agentId ?? '',
      tool: call.name,
      args: call.args,
      ...(operation === undefined ? {} : { operation }),
      ...(subject === undefined ? {} : { subject }),
      ...(ctx.hooks?.cwd === undefined ? {} : { cwd: ctx.hooks.cwd }),
      ...(ctx.hooks?.runId === undefined ? {} : { runId: ctx.hooks.runId }),
      ...(ctx.hooks?.threadId === undefined ? {} : { threadId: ctx.hooks.threadId }),
    });
  } catch {
    return undefined;
  }
}
