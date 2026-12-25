import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationCreateToolInput, TargetFields } from './automation-target-input.ts';

export function scriptsOf(scripts: Record<string, unknown>): Record<string, unknown> {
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

export function threadTargetFor(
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
      'targetKind "existing" needs threadId (threads action "list" shows the ids); use "new" for a dedicated thread',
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

export function notifyTargetOf(input: NotifyFields): Record<string, unknown> {
  if (input.threadId !== undefined || input.agentId !== undefined) {
    throw new Error('targetKind "notify" delivers a notification: omit threadId and agentId');
  }
  if (input.channel === undefined || input.recipient === undefined) {
    throw new Error('targetKind "notify" needs both channel and recipient');
  }
  return { kind: 'notify', channel: input.channel, recipient: input.recipient };
}

export function scriptTargetOf(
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

export function workflowTargetOf(input: TargetFields): Record<string, unknown> {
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
    throw new Error(
      'workflowVersion must be a workflow version id when passed; omit it for latest',
    );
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

export function createTargetOf(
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

export function rejectWorkflowFieldsForOtherTargets(input: TargetFields): void {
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
