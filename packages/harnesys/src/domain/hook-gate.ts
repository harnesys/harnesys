import type { AgentHook, HookHandlerSpec, HookHandlerType } from '@harnesys/contracts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { HookBinding } from './hook.ts';
import { toolPermissionKey } from './tool-actions.ts';

export type HookPolicyKey = 'tool:shell' | 'tool:fetch' | 'tool:mcp' | 'tool:agents_spawn';

export interface HookGateStatus {
  status: 'granted' | 'denied';
  /** Tool policy key that controls this hook handler (e.g. `tool:shell`). */
  permission?: HookPolicyKey;
  reason?: string;
}

export interface DroppedHook {
  hookId: string;
  event: string;
  reason: string;
}

export interface ResolvedHookBindings {
  bindings: HookBinding[];
  dropped: DroppedHook[];
}

const HANDLER_POLICY_KEYS: Record<Exclude<HookHandlerType, 'prompt'>, HookPolicyKey> = {
  command: toolPermissionKey('shell') as HookPolicyKey,
  http: toolPermissionKey('fetch') as HookPolicyKey,
  mcp_tool: toolPermissionKey('mcp') as HookPolicyKey,
  agent: toolPermissionKey('agents_spawn') as HookPolicyKey,
};

export function hookRequiredPolicyKey(handlerType: HookHandlerType): HookPolicyKey | undefined {
  if (handlerType === 'prompt') {
    return undefined;
  }
  return HANDLER_POLICY_KEYS[handlerType];
}

export function hookGateStatus(
  handler: HookHandlerSpec,
  permissions: PermissionMap | undefined,
): HookGateStatus {
  const policyKey = hookRequiredPolicyKey(handler.type);
  if (policyKey === undefined) {
    return { status: 'granted' };
  }
  const gate = permissions?.[policyKey] ?? 'ask';
  if (gate === 'allow') {
    return { status: 'granted', permission: policyKey };
  }
  return {
    status: 'denied',
    permission: policyKey,
    reason: `requires ${policyKey} = Allow (current: ${gate})`,
  };
}

export function hookIdOf(hook: AgentHook, agentId: string, index: number): string {
  return hook.id ?? `${agentId}:${hook.event}:${index}`;
}

export function resolveHookBindings(
  hooks: AgentHook[],
  opts: {
    agentId: string;
    root: string;
    permissions?: PermissionMap;
  },
): ResolvedHookBindings {
  const bindings: HookBinding[] = [];
  const dropped: DroppedHook[] = [];
  hooks.forEach((hook, index) => {
    const hookId = hookIdOf(hook, opts.agentId, index);
    if (hook.enabled === false) {
      dropped.push({ hookId, event: hook.event, reason: 'disabled' });
      return;
    }
    const gate = hookGateStatus(hook.handler, opts.permissions);
    if (gate.status === 'denied') {
      dropped.push({ hookId, event: hook.event, reason: gate.reason ?? 'denied' });
      return;
    }
    bindings.push({
      id: hookId,
      origin: 'agent',
      event: hook.event,
      ...(hook.matcher !== undefined ? { matcher: hook.matcher } : {}),
      handler: hook.handler,
      vars: { pluginRoot: opts.root, pluginData: opts.root },
    });
  });
  return { bindings, dropped };
}
