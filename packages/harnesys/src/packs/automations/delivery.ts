import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationInstance } from '../../ports/automation-admin.ts';

export interface AutomationDelivery {
  kind: 'thread' | 'notify' | 'script' | 'workflow';
  threadId?: string;
  agentId?: string;
  channel?: string;
  workflowId?: string;
  workflowVersion?: string;
  runsInThisThread?: boolean;
  runsThisAgent?: boolean;
  targetMissing?: boolean;
  /** Present when a fire does not run the calling agent in the calling thread. */
  warning?: string;
  note?: string;
}

function idOf(target: Record<string, unknown> | null, key: string): string | null {
  const value = target?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function deliveryOf(
  instance: AutomationInstance,
  scope: CapabilityScope,
): AutomationDelivery {
  if (instance.targetKind === 'notify') {
    return notifyDeliveryOf(instance);
  }
  if (instance.targetKind === 'script') {
    return scriptDeliveryOf();
  }
  if (instance.targetKind === 'workflow') {
    return workflowDeliveryOf(instance);
  }
  return threadDeliveryOf(instance, scope);
}

function notifyDeliveryOf(instance: AutomationInstance): AutomationDelivery {
  return {
    kind: 'notify',
    ...(instance.channel === null ? {} : { channel: instance.channel }),
    note: 'A notification target runs no agent; automation_logs action "fires" journals each delivery with its outcome.',
  };
}

function scriptDeliveryOf(): AutomationDelivery {
  return {
    kind: 'script',
    note: 'A script target runs without an agent; automation_logs action "fires" journals each run and action "script_runs" shows its output.',
  };
}

function workflowDeliveryOf(instance: AutomationInstance): AutomationDelivery {
  const workflowId = idOf(instance.target, 'workflowId');
  const workflowVersion = idOf(instance.target, 'workflowVersion');
  return {
    kind: 'workflow',
    ...(workflowId === null ? {} : { workflowId }),
    ...(workflowVersion === null ? {} : { workflowVersion }),
    note: 'A workflow target starts a workflow run without an agent in this chat; automation_logs action "fires" journals each fire with the workflow runId.',
  };
}

function threadDeliveryOf(
  instance: AutomationInstance,
  scope: CapabilityScope,
): AutomationDelivery {
  const threadId = idOf(instance.target, 'threadId');
  const agentId = idOf(instance.target, 'agentId');
  const runsInThisThread = threadId === scope.threadId;
  const runsThisAgent = agentId === scope.agentId;
  if (instance.targetMissing === true) {
    return {
      kind: 'thread',
      ...(threadId === null ? {} : { threadId }),
      ...(agentId === null ? {} : { agentId }),
      runsInThisThread,
      runsThisAgent,
      targetMissing: true,
      warning:
        instance.targetWarning ??
        `Wake thread ${threadId ?? 'none'} no longer exists: this automation fires nothing. Retarget it to an existing thread or delete it.`,
    };
  }
  return {
    kind: 'thread',
    ...(threadId === null ? {} : { threadId }),
    ...(agentId === null ? {} : { agentId }),
    runsInThisThread,
    runsThisAgent,
    ...(runsInThisThread && runsThisAgent
      ? {}
      : { warning: deliveryWarning(threadId, agentId, scope, runsInThisThread, runsThisAgent) }),
  };
}

export interface AutomationReadback {
  fires: { tool: 'automation_logs'; action: 'fires'; instanceId: string };
  thread?: { tool: 'threads action "tail"'; threadId: string };
}

export function readbackOf(instance: AutomationInstance): AutomationReadback {
  const threadId = idOf(instance.target, 'threadId');
  return {
    fires: { tool: 'automation_logs', action: 'fires', instanceId: instance.instanceId },
    ...(threadId === null ? {} : { thread: { tool: 'threads action "tail"', threadId } }),
  };
}

function deliveryWarning(
  threadId: string | null,
  agentId: string | null,
  scope: CapabilityScope,
  runsInThisThread: boolean,
  runsThisAgent: boolean,
): string {
  const destination = `thread ${threadId ?? 'none'}`;
  if (!runsThisAgent && !runsInThisThread) {
    return `Fires run agent ${agentId ?? 'none'} in ${destination}, not you in this chat (thread ${scope.threadId}); this conversation sees nothing. Only the target agent is woken there — read automation_logs action "fires" or threads action "tail" ${threadId ?? ''} for outcomes. To wake yourself here, use targetKind "current".`;
  }
  if (!runsThisAgent) {
    return `Fires run agent ${agentId ?? 'none'}, not you, so this chat sees nothing. Only the target agent is woken on each fire — read automation_logs action "fires" for outcomes. To run yourself here, use targetKind "current".`;
  }
  return `Fires run you but land in ${destination}, not this chat (thread ${scope.threadId}); this conversation sees nothing. Read automation_logs action "fires" or threads action "tail" ${threadId ?? ''} for outcomes. To land fires here, use targetKind "current".`;
}
