import type { Logger } from '@harnesys/brix';
import {
  type TriggerPost,
  TriggerPostSchema,
  type WorkspaceRef,
  WorkspaceRefSchema,
} from '@harnesys/contracts';
import type { TriggerScriptRunRepositoryPort } from '../../../domain/addons/ports/trigger-script-run-repository.port.ts';
import type { RegisterPostScriptInput, TriggerScriptContext } from './trigger-script-types.ts';

export interface DeferredPostPayload {
  context: TriggerScriptContext;
  post: TriggerPost;
  cwd: string | null;
}

export interface DeferredPostDeps {
  runs: TriggerScriptRunRepositoryPort;
  logger: Logger;
  registerPost: (input: RegisterPostScriptInput) => Promise<void>;
}

export async function deliverDeferred(
  orgId: string,
  itemId: string,
  runId: string,
  deps: DeferredPostDeps,
): Promise<void> {
  const raw = await deps.runs.peekDeferred(orgId, itemId);
  if (raw === null) {
    return;
  }
  const payload = parseDeferredInput(raw);
  if (payload === null) {
    deps.logger.warn({ orgId, itemId, runId }, 'deferred trigger post payload invalid');
    await deps.runs.dropDeferred(orgId, itemId);
    return;
  }
  await deps.registerPost({
    context: payload.context,
    post: payload.post,
    cwd: payload.cwd,
    runId,
  });
  await deps.runs.dropDeferred(orgId, itemId);
}

function parseDeferredInput(raw: string): DeferredPostPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const record = objectOf(value);
  if (record === null) {
    return null;
  }
  const context = contextOf(record.context);
  const post = TriggerPostSchema.safeParse(record.post);
  if (context === null || !post.success) {
    return null;
  }
  const cwd = record.cwd;
  if (cwd !== undefined && cwd !== null && typeof cwd !== 'string') {
    return null;
  }
  return {
    context,
    post: post.data,
    cwd: typeof cwd === 'string' ? cwd : null,
  };
}

function contextOf(value: unknown): TriggerScriptContext | null {
  const record = objectOf(value);
  if (record === null) {
    return null;
  }
  const {
    orgId,
    addonId,
    instanceId,
    triggerId,
    label,
    threadId,
    agentId,
    workspace,
    firedAt,
    payload,
  } = record;
  if (
    !isString(orgId) ||
    !isString(addonId) ||
    !isString(instanceId) ||
    !isString(triggerId) ||
    (threadId !== undefined && !isString(threadId)) ||
    (agentId !== undefined && !isString(agentId)) ||
    !isString(firedAt)
  ) {
    return null;
  }
  const parsedWorkspace = workspace === undefined ? null : WorkspaceRefSchema.safeParse(workspace);
  if (workspace !== undefined && !parsedWorkspace?.success) {
    return null;
  }
  return {
    orgId,
    addonId,
    instanceId,
    triggerId,
    ...(isString(label) ? { label } : {}),
    ...(isString(threadId) ? { threadId } : {}),
    ...(isString(agentId) ? { agentId } : {}),
    ...(parsedWorkspace?.success ? { workspace: parsedWorkspace.data as WorkspaceRef } : {}),
    firedAt,
    ...(payload === undefined ? {} : { payload }),
  };
}

function objectOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}
