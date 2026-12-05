import type { CapabilityScope } from '../../domain/pack.ts';
import type { AutomationInstance } from '../../ports/automation-admin.ts';

export interface AutomationDelivery {
  kind: 'thread' | 'notify';
  threadId?: string;
  agentId?: string;
  channel?: string;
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
    return {
      kind: 'notify',
      ...(instance.channel === null ? {} : { channel: instance.channel }),
      note: 'A notification target runs no agent; automation_fires journals each delivery with its outcome.',
    };
  }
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

function deliveryWarning(
  threadId: string | null,
  agentId: string | null,
  scope: CapabilityScope,
  runsInThisThread: boolean,
  runsThisAgent: boolean,
): string {
  const destination = `thread ${threadId ?? 'none'}`;
  if (!runsThisAgent && !runsInThisThread) {
    return `Fires run agent ${agentId ?? 'none'} in ${destination}, not you in this chat (thread ${scope.threadId}); this conversation sees nothing. Only the target agent is woken there — read automation_fires or threads_tail ${threadId ?? ''} for outcomes. To wake yourself here, omit threadId/agentId.`;
  }
  if (!runsThisAgent) {
    return `Fires run agent ${agentId ?? 'none'}, not you, so this chat sees nothing. Only the target agent is woken on each fire — read automation_fires for outcomes. To run yourself here, omit agentId or pass ${scope.agentId}.`;
  }
  return `Fires run you but land in ${destination}, not this chat (thread ${scope.threadId}); this conversation sees nothing. Read automation_fires or threads_tail ${threadId ?? ''} for outcomes. To land fires here, omit threadId.`;
}
