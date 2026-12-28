import type { TriggerInstanceRow } from '../../domain/addons/ports/trigger-instance-repository.port.ts';

function parseTargetObject(instance: TriggerInstanceRow): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(instance.targetJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function triggerInstanceThreadId(instance: TriggerInstanceRow): string | undefined {
  const parsed = parseTargetObject(instance);
  if (parsed === undefined) {
    return undefined;
  }
  const threadId = parsed.threadId;
  return typeof threadId === 'string' && threadId ? threadId : undefined;
}

export function triggerInstanceAgentId(instance: TriggerInstanceRow): string | undefined {
  const parsed = parseTargetObject(instance);
  if (parsed === undefined) {
    return undefined;
  }
  if (parsed.kind !== undefined && parsed.kind !== 'thread') {
    return undefined;
  }
  const agentId = parsed.agentId;
  return typeof agentId === 'string' && agentId ? agentId : undefined;
}
