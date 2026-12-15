import type { TriggerPost, TriggerPre, WorkspaceRef } from '@harnesys/contracts';
import type { ThreadEventNote } from '@harnesys/studio-shared';
import type { TriggerScriptPendingPost } from '../../../domain/addons/ports/trigger-script-run-repository.port.ts';
import type { TriggerRunStatus } from './trigger-script-harness.ts';
import type { PreScriptSkipReason } from './trigger-script-policy.ts';
import type { TriggerScriptRunMeta } from './trigger-script-process.port.ts';

export interface TriggerScriptContext {
  orgId: string;
  addonId: string;
  instanceId: string;
  triggerId: string;
  label?: string;
  threadId?: string;
  agentId?: string;
  workspace?: WorkspaceRef;
  payload?: unknown;
  firedAt: string;
}

export function scriptRunMeta(
  stage: 'pre' | 'post',
  ref: { orgId: string; addonId: string; instanceId: string; triggerId?: string; label?: string },
  options?: { test?: boolean },
): TriggerScriptRunMeta {
  const label = ref.label?.trim();
  return {
    orgId: ref.orgId,
    addonId: ref.addonId,
    instanceId: ref.instanceId,
    triggerId: ref.triggerId ?? '',
    ...(label === undefined || label === '' ? {} : { label }),
    stage,
    ...(options?.test === true ? { test: true } : {}),
  };
}

export interface RunPreScriptInput extends TriggerScriptContext {
  pre: TriggerPre;
}

export interface PreScriptRunOutcome {
  proceed: boolean;
  cwd: string | null;
  reason?: PreScriptSkipReason;
  note?: ThreadEventNote;
}

export interface RegisterPostScriptInput {
  context: TriggerScriptContext;
  post: TriggerPost;
  runId: string;
  cwd: string | null;
}

export interface RegisterDeferredPostInput {
  itemId: string;
  context: TriggerScriptContext;
  post: TriggerPost;
  cwd: string | null;
}

export interface RunPostNowInput {
  context: TriggerScriptContext;
  post: TriggerPost;
  cwd: string | null;
  runStatus: TriggerRunStatus;
}

export interface RunPostScriptInput {
  pending: TriggerScriptPendingPost;
  runStatus: TriggerRunStatus;
}

export interface RunBase {
  orgId: string;
  instanceId: string;
  addonId: string;
  stage: 'pre' | 'post';
  runId: string | null;
  cwd: string;
}

export interface PostIdentity {
  orgId: string;
  instanceId: string;
  addonId: string;
}
