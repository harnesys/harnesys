import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationCreateInput, AutomationUpdateInput } from '../../ports/automation-admin.ts';
import {
  createTargetOf,
  notifyTargetOf,
  rejectWorkflowFieldsForOtherTargets,
  scriptsOf,
  scriptTargetOf,
  threadTargetFor,
  workflowTargetOf,
} from './automation-target-builders.ts';
import type {
  AutomationCreateToolInput,
  AutomationUpdateToolInput,
  TargetFields,
  UpdateTargetPayload,
} from './automation-target-input.ts';
import type { AutomationToolsDeps } from './schemas.ts';
import { resolveAutomationWorkspace } from './workspace.ts';

export * from './automation-target-input.ts';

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
