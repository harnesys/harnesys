import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationCreateInput } from '../../ports/automation-admin.ts';

export interface TargetFields {
  threadId?: string;
  agentId?: string;
  modeId?: string;
  workspace?: Record<string, unknown>;
  scripts?: Record<string, unknown>;
}

export interface AutomationCreateToolInput extends TargetFields {
  addonId?: string;
  kind?: string;
  label: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
  channel?: string;
  recipient?: Record<string, string>;
}

function scriptsOf(scripts: Record<string, unknown>): Record<string, unknown> {
  return scripts.pre === undefined && scripts.post === undefined
    ? {}
    : { ...scripts, acknowledged: true };
}

export function targetOf(input: TargetFields, scope: CapabilityScope): Record<string, unknown> {
  const target: Record<string, unknown> = {
    threadId: input.threadId ?? scope.threadId,
    agentId: input.agentId ?? scope.agentId,
  };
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

export function notifyTargetOf(input: AutomationCreateToolInput): Record<string, unknown> | null {
  const hasNotify = input.channel !== undefined || input.recipient !== undefined;
  const hasThread = input.threadId !== undefined || input.agentId !== undefined;
  if (hasNotify && hasThread) {
    throw new Error(
      'choose either a thread target (threadId/agentId) or a notification target (channel/recipient), not both',
    );
  }
  if (!hasNotify) {
    return null;
  }
  if (input.channel === undefined || input.recipient === undefined) {
    throw new Error('a notification target needs both channel and recipient');
  }
  return { kind: 'notify', channel: input.channel, recipient: input.recipient };
}

export function createPayloadOf(
  input: AutomationCreateToolInput,
  scope: CapabilityScope,
): AutomationCreateInput {
  return {
    addonId: input.addonId,
    kind: input.kind,
    label: input.label,
    config: input.config,
    instructions: input.instructions,
    enabled: input.enabled,
    target: notifyTargetOf(input) ?? targetOf(input, scope),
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
  return Object.keys(patch).length === 0 ? undefined : patch;
}
