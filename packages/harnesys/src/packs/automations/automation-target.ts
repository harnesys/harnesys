import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationCreateInput, AutomationUpdateInput } from '../../ports/automation-admin.ts';
import type { AutomationToolsDeps } from './schemas.ts';
import { resolveAutomationWorkspace } from './workspace.ts';

export const AUTOMATION_TARGET_KINDS = [
  'current',
  'new',
  'existing',
  'script',
  'notify',
  'workflow',
] as const;
export type AutomationTargetKind = (typeof AUTOMATION_TARGET_KINDS)[number];

export const AUTOMATION_UPDATE_TARGET_KINDS = [
  'current',
  'new',
  'existing',
  'script',
  'notify',
  'workflow',
] as const;
export type AutomationUpdateTargetKind = (typeof AUTOMATION_UPDATE_TARGET_KINDS)[number];

export interface TargetFields {
  threadId?: string;
  agentId?: string;
  modeId?: string;
  workspace?: Record<string, unknown>;
  scripts?: Record<string, unknown>;
  workflowId?: string;
  workflowVersion?: string;
  args?: Record<string, unknown>;
}

export interface AutomationCreateToolInput extends TargetFields {
  addonId?: string;
  kind?: string;
  label: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
  targetKind: AutomationTargetKind;
  clientKey?: string;
  once?: boolean;
  channel?: string;
  recipient?: Record<string, string>;
}

export interface AutomationUpdateToolInput extends TargetFields {
  instanceId: string;
  label?: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
  targetKind?: AutomationUpdateTargetKind;
  once?: boolean;
  channel?: string;
  recipient?: Record<string, string>;
}

export interface UpdateTargetPayload {
  target?: Record<string, unknown>;
  replaceTarget?: boolean;
  originThreadId?: string;
}

function scriptsOf(scripts: Record<string, unknown>): Record<string, unknown> {
  return scripts.pre === undefined && scripts.post === undefined
    ? {}
    : { ...scripts, acknowledged: true };
}

function withTargetFields(
  target: Record<string, unknown>,
  input: TargetFields,
): Record<string, unknown> {
  if (input.modeId !== undefined) {
    target.modeId = input.modeId;
  }
  if (input.workspace !== undefined) {
    target.workspace = input.workspace;
  }
  if (input.scripts !== undefined) {
    target.scripts = scriptsOf(input.scripts);
  }
  return target;
}

function threadTargetFor(
  kind: 'current' | 'new' | 'existing',
  input: TargetFields,
  scope: CapabilityScope,
): Record<string, unknown> {
  if (kind === 'current') {
    if (input.threadId !== undefined) {
      throw new Error(
        'targetKind "current" targets this chat: omit threadId; use "existing" to wake a known thread',
      );
    }
    if (input.agentId !== undefined) {
      throw new Error(
        'targetKind "current" runs you in this chat: omit agentId; use "new" or "existing" to run another agent',
      );
    }
    return withTargetFields({ threadId: scope.threadId, agentId: scope.agentId }, input);
  }
  if (kind === 'new') {
    if (input.threadId !== undefined) {
      throw new Error(
        'targetKind "new" creates a dedicated thread for agentId: omit threadId; use "existing" to wake a known thread',
      );
    }
    return withTargetFields({ agentId: input.agentId ?? scope.agentId }, input);
  }
  if (input.threadId === undefined) {
    throw new Error(
      'targetKind "existing" needs threadId (threads_list shows the ids); use "new" for a dedicated thread',
    );
  }
  return withTargetFields(
    { threadId: input.threadId, agentId: input.agentId ?? scope.agentId },
    input,
  );
}

interface NotifyFields {
  threadId?: string;
  agentId?: string;
  channel?: string;
  recipient?: Record<string, string>;
}

function notifyTargetOf(input: NotifyFields): Record<string, unknown> {
  if (input.threadId !== undefined || input.agentId !== undefined) {
    throw new Error('targetKind "notify" delivers a notification: omit threadId and agentId');
  }
  if (input.channel === undefined || input.recipient === undefined) {
    throw new Error('targetKind "notify" needs both channel and recipient');
  }
  return { kind: 'notify', channel: input.channel, recipient: input.recipient };
}

function scriptTargetOf(
  input: TargetFields,
  workspace: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (input.threadId !== undefined || input.agentId !== undefined || input.modeId !== undefined) {
    throw new Error('targetKind "script" runs without an agent: omit threadId, agentId and modeId');
  }
  if (workspace === undefined) {
    throw new Error('targetKind "script" needs workspace (a source, worktree or folder)');
  }
  if (workspace.kind === 'inherit' || workspace.kind === 'thread') {
    throw new Error('targetKind "script" workspace must be a source, worktree or folder');
  }
  if (input.scripts === undefined || input.scripts.pre === undefined) {
    throw new Error('targetKind "script" needs scripts with a pre job script');
  }
  return {
    kind: 'script',
    workspace,
    scripts: { ...input.scripts, agent: 'never', acknowledged: true },
  };
}

function workflowTargetOf(input: TargetFields): Record<string, unknown> {
  if (
    input.threadId !== undefined ||
    input.agentId !== undefined ||
    input.modeId !== undefined ||
    input.workspace !== undefined ||
    input.scripts !== undefined
  ) {
    throw new Error(
      'targetKind "workflow" starts a workflow run: omit threadId, agentId, modeId, workspace and scripts',
    );
  }
  const workflowId = input.workflowId?.trim();
  if (workflowId === undefined || workflowId === '') {
    throw new Error('targetKind "workflow" needs workflowId (workflows_list shows the ids)');
  }
  if (input.workflowVersion !== undefined && input.workflowVersion.trim() === '') {
    throw new Error('workflowVersion must be a workflow version id when passed; omit it for latest');
  }
  if (input.args !== undefined && !isPlainObject(input.args)) {
    throw new Error('args must be a JSON object of workflow inputs');
  }
  return {
    kind: 'workflow',
    workflowId,
    ...(input.workflowVersion === undefined
      ? {}
      : { workflowVersion: input.workflowVersion.trim() }),
    ...(input.args === undefined ? {} : { args: input.args }),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createTargetOf(
  input: AutomationCreateToolInput,
  targetInput: AutomationCreateToolInput,
  scope: CapabilityScope,
): Record<string, unknown> {
  if (input.targetKind === 'notify') {
    return notifyTargetOf(input);
  }
  if (input.targetKind === 'script') {
    return scriptTargetOf(input, targetInput.workspace);
  }
  if (input.targetKind === 'workflow') {
    return workflowTargetOf(input);
  }
  return threadTargetFor(input.targetKind, targetInput, scope);
}

function rejectWorkflowFieldsForOtherTargets(input: TargetFields): void {
  if (
    input.workflowId !== undefined ||
    input.workflowVersion !== undefined ||
    input.args !== undefined
  ) {
    throw new Error(
      'workflowId, workflowVersion and args belong to targetKind "workflow": remove them or set targetKind workflow',
    );
  }
}

export async function createPayloadOf(
  deps: AutomationToolsDeps,
  input: AutomationCreateToolInput,
  scope: CapabilityScope,
): Promise<AutomationCreateInput> {
  const workspace =
    input.targetKind === 'workflow'
      ? undefined
      : await resolveAutomationWorkspace(deps, scope, input.workspace);
  const targetInput: AutomationCreateToolInput =
    workspace === undefined ? input : { ...input, workspace: workspace as Record<string, unknown> };
  if (
    input.targetKind !== 'notify' &&
    (input.channel !== undefined || input.recipient !== undefined)
  ) {
    throw new Error(
      input.targetKind === 'workflow'
        ? 'channel and recipient belong to targetKind "notify": remove them or use targetKind notify'
        : 'channel and recipient belong to targetKind "notify": remove them or set notify',
    );
  }
  if (input.targetKind !== 'workflow') {
    rejectWorkflowFieldsForOtherTargets(input);
  }
  return {
    addonId: input.addonId,
    kind: input.kind,
    label: input.label,
    config: input.config,
    instructions: input.instructions,
    enabled: input.enabled,
    once: input.once,
    target: createTargetOf(input, targetInput, scope),
    ...(input.targetKind === 'new' ? { originThreadId: scope.threadId } : {}),
    ...(input.clientKey === undefined ? {} : { clientKey: input.clientKey }),
  };
}

export function updateTargetPayloadOf(
  input: AutomationUpdateToolInput,
  scope: CapabilityScope,
): UpdateTargetPayload {
  if (input.targetKind === undefined) {
    if (input.channel !== undefined || input.recipient !== undefined) {
      throw new Error(
        'channel and recipient replace the target with targetKind "notify": pass both plus targetKind notify',
      );
    }
    const patch = targetPatchOf(input);
    return patch === undefined ? {} : { target: patch };
  }
  if (input.targetKind === 'notify') {
    rejectWorkflowFieldsForOtherTargets(input);
    return { target: notifyTargetOf(input), replaceTarget: true };
  }
  if (input.targetKind === 'workflow') {
    if (input.channel !== undefined || input.recipient !== undefined) {
      throw new Error(
        'channel and recipient belong to targetKind "notify": remove them or use targetKind notify',
      );
    }
    return { target: workflowTargetOf(input), replaceTarget: true };
  }
  if (input.channel !== undefined || input.recipient !== undefined) {
    throw new Error(
      'channel and recipient belong to targetKind "notify": remove them or set notify',
    );
  }
  rejectWorkflowFieldsForOtherTargets(input);
  if (input.targetKind === 'script') {
    return {
      target: scriptTargetOf(input, input.workspace),
      replaceTarget: true,
    };
  }
  return {
    target: threadTargetFor(input.targetKind, input, scope),
    replaceTarget: true,
    ...(input.targetKind === 'new' ? { originThreadId: scope.threadId } : {}),
  };
}

export async function updateRequestOf(
  deps: AutomationToolsDeps,
  input: AutomationUpdateToolInput,
  scope: CapabilityScope,
): Promise<AutomationUpdateInput> {
  const workspace =
    input.targetKind === 'workflow'
      ? undefined
      : await resolveAutomationWorkspace(deps, scope, input.workspace);
  const targetInput: AutomationUpdateToolInput =
    workspace === undefined ? input : { ...input, workspace: workspace as Record<string, unknown> };
  return {
    instanceId: input.instanceId,
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.config === undefined ? {} : { config: input.config }),
    ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
    ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
    ...(input.once === undefined ? {} : { once: input.once }),
    ...updateTargetPayloadOf(targetInput, scope),
  };
}

export function targetPatchOf(input: TargetFields): Record<string, unknown> | undefined {
  const patch: Record<string, unknown> = {};
  if (input.threadId !== undefined) {
    patch.threadId = input.threadId;
  }
  if (input.agentId !== undefined) {
    patch.agentId = input.agentId;
  }
  if (input.modeId !== undefined) {
    patch.modeId = input.modeId;
  }
  if (input.workspace !== undefined) {
    patch.workspace = input.workspace;
  }
  if (input.scripts !== undefined) {
    patch.scripts = scriptsOf(input.scripts);
  }
  if (input.workflowId !== undefined) {
    patch.workflowId = input.workflowId;
  }
  if (input.workflowVersion !== undefined) {
    patch.workflowVersion = input.workflowVersion;
  }
  if (input.args !== undefined) {
    patch.args = input.args;
  }
  return Object.keys(patch).length === 0 ? undefined : patch;
}
