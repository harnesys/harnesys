import { runToolGuards } from '../adapters/actions/tool-guard.ts';
import { isSandboxDeniedStateCall } from '../constants.ts';
import { AskUserInterrupt, WaitInterrupt } from '../domain/errors.ts';
import type { JsonSchema } from '../domain/json-schema.ts';
import { pollObservationsOf } from '../domain/poll-guard.ts';
import type { ToolDefinition } from '../ports/tools.ts';
import { presentCallOutput, presentCallResult, serializeToolOutput } from './clip-tool-output.ts';
import { unsupportedControlIntentText } from './graph-agent-controls.ts';
import {
  emitHook,
  hookAskReason,
  hookBlockedReason,
  hookUpdateInputOf,
  hookUpdateOutputOf,
} from './hooks/emit-hook.ts';
import { effectiveToolPolicyGate } from './permissions.ts';
import { redactSecrets } from './redact-secrets.ts';
import {
  clearCheckpoint,
  isGranted,
  loadCheckpoint,
  recordCompleted,
  recordDenied,
  recordGranted,
  toolCallGrantHash,
  validCheckpointEntries,
} from './tool-approve-checkpoint.ts';
import { ensureAskInterruptId, isAskResumeForCall, isWaitResumeForCall } from './tool-ask.ts';
import { unavailableToolText } from './tool-availability.ts';
import type { ToolCallContext, ToolCallResult } from './tool-call.ts';
import { buildToolMessage, type ToolMessage } from './tool-message.ts';
import {
  applyPermissionGate,
  isPermissionGateDone,
  PERMISSION_RESUME_SCHEMA,
  type PermissionGatePass,
  permissionResumeMatches,
  resumeApproved,
  sandboxDenyText,
  sandboxSharedStateDenyText,
  skippedGateResult,
} from './tool-permission.ts';
import { runBatchWorkerPool } from './tool-pool.ts';
import { validateToolInput } from './tool-registry.ts';
import { loadedToolsOf } from './tools/exposure.ts';
import { canonicalJson } from './workflows/canonical-json.ts';
export interface ToolCallBatchOutcome {
  results: ToolCallResult[];
  toolMessages: (ToolMessage | undefined)[];
}
export interface ApproveNodeLike {
  approve?: {
    tools: string[];
    reason: string;
    resumeSchema: JsonSchema;
  };
  concurrency?: 'parallel' | 'sequential';
}
export interface PreparedToolCall {
  name: string;
  args: unknown;
  id: string;
}
export interface ApproveResumePayload {
  approved?: boolean;
}
export interface SingleToolCallDone {
  result: ToolCallResult;
  message: ToolMessage;
}
function codeError(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}
function recordApproval(approvals: string[], outcome: PermissionGatePass): void {
  if (outcome.approvalNote !== undefined) {
    approvals.push(outcome.approvalNote);
  }
}

const HOOK_ASK_PREFIX = 'perm/';

async function toolGuardGateOf(
  def: ToolDefinition,
  args: unknown,
  ctx: ToolCallContext,
): Promise<Awaited<ReturnType<typeof runToolGuards>>> {
  if (ctx.toolGuards === undefined || ctx.toolGuards.length === 0) {
    return undefined;
  }
  return await runToolGuards({
    rules: ctx.toolGuards,
    tool: def.name,
    input: args,
    cwd: ctx.paths?.cwd ?? '',
    ...(def.pathTargets === undefined ? {} : { pathTargets: def.pathTargets }),
  });
}

async function applyHookAsk(
  call: PreparedToolCall,
  ctx: ToolCallContext,
  idx: number,
  reason: string,
  requireExactGrant = false,
): Promise<SingleToolCallDone | null> {
  const grantHash = toolCallGrantHash(call.name, call.args);
  if (isGranted(ctx.state, ctx.nodeId, call.id, grantHash, requireExactGrant)) {
    return null;
  }
  if (ctx.headless) {
    const content = sandboxDenyText(call.name, 'approval');
    recordDenied(ctx.state, call.id, { tool: call.name, reason: content });
    return {
      result: { id: call.id, name: call.name, result: content, isError: true },
      message: buildToolMessage({ toolCallId: call.id, name: call.name, content }),
    };
  }
  const approved = resumeApproved(ctx);
  const resumeMatches = permissionResumeMatches(ctx, idx);
  if (resumeMatches && ctx.resumeRejected === true) {
    ctx.resumePayload = undefined;
    const skipped = skippedGateResult(call, ctx);
    return { result: skipped.result, message: skipped.message };
  }
  if (!resumeMatches || approved === null) {
    throw new AskUserInterrupt({
      prompt: reason,
      source: 'permission',
      tool: { name: call.name, input: call.args, toolCallId: call.id },
      interruptId: `${HOOK_ASK_PREFIX}${ctx.nodeExecutionId}/${idx}`,
      resumeSchema: PERMISSION_RESUME_SCHEMA,
    });
  }
  if (approved === false) {
    const skipped = skippedGateResult(call, ctx);
    ctx.resumePayload = undefined;
    return { result: skipped.result, message: skipped.message };
  }
  recordGranted(ctx.state, ctx.nodeId, call.id, grantHash);
  ctx.resumePayload = undefined;
  return null;
}
export async function runSingleToolCall(
  call: PreparedToolCall,
  ctx: ToolCallContext,
  idx: number,
): Promise<SingleToolCallDone> {
  const message = (content: string): ToolMessage =>
    buildToolMessage({ toolCallId: call.id, name: call.name, content });
  if (ctx.headless && isSandboxDeniedStateCall(call.name, call.args)) {
    const content = sandboxSharedStateDenyText(call.name);
    return {
      result: { id: call.id, name: call.name, result: content, isError: true },
      message: message(content),
    };
  }
  const def = ctx.toolRegistry.get(call.name);
  if (!def) {
    const content = unavailableToolText(call.name, ctx.boundaries, ctx.toolRegistry);
    const wasLoaded = ctx.liveCapabilities === true || loadedToolsOf(ctx.state).includes(call.name);
    return {
      result: {
        id: call.id,
        name: call.name,
        result: wasLoaded ? { code: 'tool_unavailable', message: content } : content,
        isError: true,
      },
      message: message(content),
    };
  }
  const validation = validateToolInput(def.input, call.args);
  if (!validation.ok) {
    return {
      result: { id: call.id, name: call.name, result: validation.errors, isError: true },
      message: message(await presentCallOutput(ctx, call, validation.errors)),
    };
  }
  const guardGate = await toolGuardGateOf(def, call.args, ctx);
  if (guardGate?.decision === 'deny') {
    const content = guardGate.reason;
    recordDenied(ctx.state, call.id, { tool: call.name, reason: content });
    return {
      result: { id: call.id, name: call.name, result: content, isError: true },
      message: message(content),
    };
  }
  const callGate = await def.gate?.(call.args, {
    cwd: ctx.paths?.cwd ?? '',
    paths: { threadDir: ctx.paths?.threadDir },
    fileAccess: ctx.fileAccess,
    osSandbox: ctx.osSandbox,
  });
  if (callGate?.decision === 'deny') {
    const content = callGate.reason;
    recordDenied(ctx.state, call.id, { tool: call.name, reason: content });
    return {
      result: { id: call.id, name: call.name, result: content, isError: true },
      message: message(content),
    };
  }
  const batchApprovedBeforeCall = ctx.resumeInterruptId === `batch/${ctx.nodeExecutionId}/${idx}`;
  const grantedBeforeCall = loadCheckpoint(ctx.state, ctx.nodeId)?.granted?.[call.id] !== undefined;
  const gateAllowedByRule = callGate?.decision === 'allow';
  const approvals: string[] = [];
  const policy = effectiveToolPolicyGate(def, call.args, ctx.permissions);
  const explicitPolicy = ctx.permissions?.[policy.key] !== undefined;
  if (policy.gate === 'deny') {
    const content = `permission denied: ${policy.key}`;
    await emitHook(ctx.hooks, 'PermissionDenied', {
      tool_name: call.name,
      tool_input: call.args,
      tool_use_id: call.id,
      reason: content,
    });
    return {
      result: { id: call.id, name: call.name, result: content, isError: true },
      message: message(content),
    };
  }
  if (
    policy.gate === 'ask' &&
    callGate?.decision !== 'ask' &&
    !(gateAllowedByRule && !explicitPolicy)
  ) {
    const outcome = await applyPermissionGate({
      call,
      ctx,
      idx,
      operation: policy.key,
    });
    if (isPermissionGateDone(outcome)) {
      return outcome;
    }
    recordApproval(approvals, outcome);
  }
  if (callGate?.decision === 'ask') {
    const outcome = await applyPermissionGate({
      call,
      ctx,
      idx,
      operation: policy.key,
      subject: callGate.subject,
    });
    if (isPermissionGateDone(outcome)) {
      return outcome;
    }
    recordApproval(approvals, outcome);
  }
  if (ctx.signal.aborted) {
    return {
      result: {
        id: call.id,
        name: call.name,
        result: 'cancelled',
        isError: false,
        cancelled: true,
      },
      message: message('cancelled'),
    };
  }
  let execArgs: unknown = call.args;
  try {
    if (!ctx.paths?.cwd) {
      throw new Error('paths.cwd is required');
    }
    const pre = await emitHook(ctx.hooks, 'PreToolUse', {
      tool_name: call.name,
      tool_input: call.args,
      tool_use_id: call.id,
    });
    const preBlocked = hookBlockedReason(pre);
    if (preBlocked !== undefined) {
      return {
        result: { id: call.id, name: call.name, result: preBlocked, isError: true },
        message: message(preBlocked),
      };
    }
    const updatedInput = hookUpdateInputOf(pre);
    execArgs = updatedInput ?? call.args;
    const inputMutated =
      updatedInput !== undefined && canonicalJson(execArgs) !== canonicalJson(call.args);
    const execCall: PreparedToolCall = inputMutated
      ? { id: call.id, name: call.name, args: execArgs }
      : call;
    let execGate: Awaited<ReturnType<NonNullable<typeof def.gate>>> | undefined;
    let execPolicy: ReturnType<typeof effectiveToolPolicyGate> | undefined;
    if (inputMutated) {
      if (ctx.headless && isSandboxDeniedStateCall(call.name, execArgs)) {
        const content = sandboxSharedStateDenyText(call.name);
        return {
          result: { id: call.id, name: call.name, result: content, isError: true },
          message: message(content),
        };
      }
      const execValidation = validateToolInput(def.input, execArgs);
      if (!execValidation.ok) {
        return {
          result: { id: call.id, name: call.name, result: execValidation.errors, isError: true },
          message: message(await presentCallOutput(ctx, execCall, execValidation.errors)),
        };
      }
      const execGuardGate = await toolGuardGateOf(def, execArgs, ctx);
      if (execGuardGate?.decision === 'deny') {
        const content = execGuardGate.reason;
        recordDenied(ctx.state, call.id, { tool: call.name, reason: content });
        return {
          result: { id: call.id, name: call.name, result: content, isError: true },
          message: message(content),
        };
      }
      execGate = await def.gate?.(execArgs, {
        cwd: ctx.paths?.cwd ?? '',
        paths: { threadDir: ctx.paths?.threadDir },
        fileAccess: ctx.fileAccess,
        osSandbox: ctx.osSandbox,
      });
      if (execGate?.decision === 'deny') {
        const content = execGate.reason;
        recordDenied(ctx.state, call.id, { tool: call.name, reason: content });
        return {
          result: { id: call.id, name: call.name, result: content, isError: true },
          message: message(content),
        };
      }
      execPolicy = effectiveToolPolicyGate(def, execArgs, ctx.permissions);
      if (execPolicy.gate === 'deny') {
        const content = `permission denied: ${execPolicy.key}`;
        await emitHook(ctx.hooks, 'PermissionDenied', {
          tool_name: call.name,
          tool_input: execArgs,
          tool_use_id: call.id,
          reason: content,
        });
        return {
          result: { id: call.id, name: call.name, result: content, isError: true },
          message: message(content),
        };
      }
    }
    const askReason = hookAskReason(pre);
    if (askReason !== undefined) {
      const parked = await applyHookAsk(execCall, ctx, idx, askReason, inputMutated);
      if (parked) {
        return parked;
      }
    }
    if (inputMutated && execPolicy !== undefined) {
      const execGateAllowedByRule = execGate?.decision === 'allow';
      const execExplicitPolicy = ctx.permissions?.[execPolicy.key] !== undefined;
      const execNeedsPolicyAsk =
        execPolicy.gate === 'ask' &&
        execGate?.decision !== 'ask' &&
        !(execGateAllowedByRule && !execExplicitPolicy);
      const execNeedsGateAsk = execGate?.decision === 'ask';
      const hadPriorApproval = approvals.length > 0 || grantedBeforeCall || batchApprovedBeforeCall;
      if (execNeedsPolicyAsk || execNeedsGateAsk || hadPriorApproval) {
        const outcome = await applyPermissionGate({
          call: execCall,
          ctx,
          idx,
          operation: execPolicy.key,
          ...(execGate?.decision === 'ask' ? { subject: execGate.subject } : {}),
          requireExactGrant: true,
        });
        if (isPermissionGateDone(outcome)) {
          return outcome;
        }
        recordApproval(approvals, outcome);
      }
    }
    const toolCtx = {
      cwd: ctx.paths.cwd,
      paths: {
        allow: ctx.paths?.allow ?? [],
        write: ctx.paths?.write ?? [],
        threadDir: ctx.paths?.threadDir,
      },
      signal: ctx.signal,
      resume:
        isAskResumeForCall(ctx.resumeInterruptId, call.id) ||
        isWaitResumeForCall(ctx.resumeInterruptId, call.id)
          ? (ctx.resume ?? undefined)
          : undefined,
      headless: ctx.headless,
      osSandbox: ctx.osSandbox,
      env: ctx.env,
      agentId: ctx.agentId,
      threadId: ctx.sessionId,
      runId: ctx.runId,
      runControl: ctx.runControl,
      process: ctx.process,
      fileAccess: ctx.fileAccess,
      loadedTools: loadedToolsOf(ctx.state),
      toolOutput: ctx.toolOutput,
      ...(ctx.pollGuard === undefined ? {} : { pollGuard: ctx.pollGuard }),
    };
    const value = await def.execute(execArgs, toolCtx);
    const post = await emitHook(ctx.hooks, 'PostToolUse', {
      tool_name: call.name,
      tool_input: execArgs,
      tool_use_id: call.id,
      tool_output: value,
    });
    const out = hookUpdateOutputOf(post) ?? value;
    const pollObservations = pollObservationsOf(out);
    if (pollObservations !== undefined && ctx.pollGuard !== undefined) {
      const verdict = ctx.pollGuard.check(call.name, pollObservations);
      if (!verdict.allow) {
        return {
          result: {
            id: call.id,
            name: call.name,
            result: verdict.message,
            isError: true,
            pollDenied: { target: verdict.target, repeats: verdict.repeats },
          },
          message: message(verdict.message),
        };
      }
    }
    if (ctx.headless && call.name === 'ask_user') {
      const reason = typeof out === 'string' ? out : serializeToolOutput(out);
      recordDenied(ctx.state, call.id, { tool: call.name, reason });
      return {
        result: { id: call.id, name: call.name, result: reason, isError: true },
        message: message(reason),
      };
    }
    if (def.revealsTools) {
      const loaded = (
        value as {
          loaded?: unknown;
        } | null
      )?.loaded;
      if (Array.isArray(loaded)) {
        const names = loaded.filter((n): n is string => typeof n === 'string');
        const prev = Array.isArray(ctx.state.loadedTools)
          ? (ctx.state.loadedTools as string[])
          : [];
        ctx.state.loadedTools = [
          ...new Set([...prev, ...names.filter((n) => ctx.toolRegistry.has(n))]),
        ];
      }
    }
    const notQueued = unsupportedControlIntentText(call.name, ctx.planNodeTypes);
    if (notQueued !== null) {
      return {
        result: { id: call.id, name: call.name, result: notQueued, isError: true },
        message: message(notQueued),
      };
    }
    const result: ToolCallResult = {
      id: call.id,
      name: call.name,
      result: out,
      isError: false,
      ...(approvals.length === 0 ? {} : { approval: approvals.join('\n') }),
    };
    return { result, message: await presentCallResult(ctx, call, result) };
  } catch (e) {
    if (
      (
        e as {
          name?: string;
        }
      ).name === 'AbortError' ||
      ctx.signal.aborted
    ) {
      return {
        result: {
          id: call.id,
          name: call.name,
          result: 'cancelled',
          isError: false,
          cancelled: true,
        },
        message: message('cancelled'),
      };
    }
    if (e instanceof AskUserInterrupt) {
      if (ctx.headless) {
        const reason = sandboxDenyText(call.name, 'user input');
        recordDenied(ctx.state, call.id, { tool: call.name, reason });
        return {
          result: { id: call.id, name: call.name, result: reason, isError: true },
          message: message(reason),
        };
      }
      ensureAskInterruptId(e, call.id);
      throw e;
    }
    if (e instanceof WaitInterrupt) {
      if (e.wakeKey !== undefined && ctx.awaitGuard !== undefined) {
        const blocked = await ctx.awaitGuard(e.wakeKey);
        if (blocked !== null) {
          return {
            result: { id: call.id, name: call.name, result: blocked, isError: true },
            message: message(blocked),
          };
        }
      }
      if (!e.interruptId) {
        e.interruptId = `wait/${call.id}`;
      }
      throw e;
    }
    const content = failureText(e);
    const post = await emitHook(ctx.hooks, 'PostToolUseFailure', {
      tool_name: call.name,
      tool_input: execArgs,
      tool_use_id: call.id,
      failure_reason: content,
    });
    const substituted = hookUpdateOutputOf(post);
    const rawText = substituted !== undefined ? serializeToolOutput(substituted) : content;
    const finalText = ctx.toolOutput?.redactSecrets === true ? redactSecrets(rawText) : rawText;
    return {
      result: {
        id: call.id,
        name: call.name,
        result: finalText,
        isError: true,
      },
      message: message(finalText),
    };
  }
}
/**
 * Domain errors carry `details` (issues, ids, paths) that the message alone
 * drops. Agents need those fields to fix the call, so they travel with the
 * tool error as JSON after the message.
 */
function failureText(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const details = (error as { details?: unknown }).details;
  if (details === undefined) {
    return error.message;
  }
  try {
    return `${error.message}\n${JSON.stringify(details)}`;
  } catch {
    return error.message;
  }
}
export async function executeApproveBatch(
  node: ApproveNodeLike,
  calls: PreparedToolCall[],
  ctx: ToolCallContext,
): Promise<ToolCallBatchOutcome> {
  const approve = node.approve;
  if (!approve) {
    codeError('approve_missing', 'executeApproveBatch requires node.approve');
  }
  const approveTools = new Set(approve.tools);
  const needsApproveIdx: number[] = [];
  const freeIdx: number[] = [];
  for (let i = 0; i < calls.length; i++) {
    const call = calls[i];
    if (!call) {
      continue;
    }
    if (approveTools.has(call.name)) {
      needsApproveIdx.push(i);
    } else {
      freeIdx.push(i);
    }
  }
  const results: (ToolCallResult | undefined)[] = new Array(calls.length);
  const toolMessages: (ToolMessage | undefined)[] = new Array(calls.length);
  const saved = loadCheckpoint(ctx.state, ctx.nodeId);
  if (saved) {
    for (const { idx, result } of validCheckpointEntries(saved, calls)) {
      const call = calls[idx];
      if (!call) {
        continue;
      }
      results[idx] = result;
      toolMessages[idx] = await presentCallResult(ctx, call, result);
    }
  }
  async function runCall(idx: number): Promise<void> {
    const call = calls[idx];
    if (!call || results[idx] !== undefined) {
      return;
    }
    const done = await runSingleToolCall(call, ctx, idx);
    results[idx] = done.result;
    toolMessages[idx] = done.message;
    recordCompleted(ctx.state, ctx.nodeId, idx, done.result);
  }
  const pendingFree = freeIdx.filter((i) => results[i] === undefined);
  if (pendingFree.length > 0) {
    const width =
      node.concurrency === 'sequential'
        ? 1
        : Math.min(pendingFree.length, ctx.hostMaxConcurrency ?? pendingFree.length);
    await runBatchWorkerPool({ indexes: pendingFree, width, run: runCall });
  }
  for (const callIdx of needsApproveIdx) {
    if (results[callIdx] !== undefined) {
      continue;
    }
    if (ctx.headless) {
      const call = calls[callIdx];
      if (!call) {
        continue;
      }
      const reason = sandboxDenyText(call.name, 'approval');
      recordDenied(ctx.state, call.id, { tool: call.name, reason });
      const denied = { id: call.id, name: call.name, result: reason, isError: true };
      results[callIdx] = denied;
      toolMessages[callIdx] = buildToolMessage({
        toolCallId: call.id,
        name: call.name,
        content: reason,
      });
      recordCompleted(ctx.state, ctx.nodeId, callIdx, denied);
      continue;
    }
    const call = calls[callIdx];
    if (!call) {
      continue;
    }
    const batchResumeMatches = ctx.resumeInterruptId === `batch/${ctx.nodeExecutionId}/${callIdx}`;
    if (batchResumeMatches && ctx.resumeRejected === true) {
      const skipped = skippedGateResult(call, ctx);
      results[callIdx] = skipped.result;
      toolMessages[callIdx] = skipped.message;
      recordCompleted(ctx.state, ctx.nodeId, callIdx, skipped.result);
      ctx.resumePayload = undefined;
    } else if (ctx.resumePayload !== undefined && batchResumeMatches) {
      const payload = ctx.resumePayload as ApproveResumePayload;
      if (payload.approved) {
        await runCall(callIdx);
      } else {
        const skipped = skippedGateResult(call, ctx);
        results[callIdx] = skipped.result;
        toolMessages[callIdx] = skipped.message;
        recordCompleted(ctx.state, ctx.nodeId, callIdx, skipped.result);
      }
      ctx.resumePayload = undefined;
    } else if (permissionResumeMatches(ctx, callIdx)) {
      await runCall(callIdx);
    } else {
      throw new AskUserInterrupt({
        prompt: approve.reason,
        source: 'approve',
        tool: { name: call.name, input: call.args, toolCallId: call.id },
        interruptId: `batch/${ctx.nodeExecutionId}/${callIdx}`,
        resumeSchema: approve.resumeSchema,
      });
    }
  }
  for (let i = 0; i < calls.length; i++) {
    if (results[i] !== undefined) {
      continue;
    }
    const call = calls[i];
    if (!call) {
      continue;
    }
    const content = 'skipped: no result recorded';
    results[i] = { id: call.id, name: call.name, result: content, isError: true, skipped: true };
    toolMessages[i] = buildToolMessage({ toolCallId: call.id, name: call.name, content });
  }
  clearCheckpoint(ctx.state, ctx.nodeId);
  return { results: results as ToolCallResult[], toolMessages };
}
