import type { ToolCallGate } from '../../ports/tools.ts';

export function agentCreatePermissionsGate(raw: unknown): ToolCallGate | undefined {
  const value = (raw ?? {}) as { action?: unknown; permissions?: unknown };
  return value.action === 'agent' && value.permissions !== undefined
    ? { decision: 'ask' }
    : undefined;
}

export function agentManagePermissionsGate(raw: unknown): ToolCallGate | undefined {
  const value = (raw ?? {}) as { action?: unknown; permissions?: unknown };
  return value.action === 'update' && value.permissions !== undefined
    ? { decision: 'ask' }
    : undefined;
}
