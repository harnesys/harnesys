import { type AgentDefinition, isToolPolicyKey, type PermissionMap } from 'harnesys';
import { isHiddenThreadKind, type ThreadRecord } from '../../domain/thread/thread.ts';

type PermissionGate = 'allow' | 'ask' | 'deny';
type GateMap = Record<string, PermissionGate>;

interface WorkflowStepThreadPolicy {
  tools?: string[];
  disabledTools?: string[];
  allowedPacks?: string[];
  permissions?: GateMap;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringsOf(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : undefined;
}

function permissionsOf(raw: unknown): GateMap | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const out: GateMap = {};
  for (const [key, gate] of Object.entries(raw)) {
    if (isToolPolicyKey(key) && (gate === 'allow' || gate === 'ask' || gate === 'deny')) {
      out[key] = gate;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function intersectNames(base: string[] | undefined, next: string[]): string[] {
  return base === undefined ? next : base.filter((name) => next.includes(name));
}

function applyCapabilities(policy: WorkflowStepThreadPolicy, caps: unknown): void {
  if (!isRecord(caps)) {
    return;
  }
  const capTools = stringsOf(caps.tools);
  if (capTools !== undefined) {
    policy.tools = intersectNames(policy.tools, capTools);
  }
  const capDisabled = stringsOf(caps.disabledTools);
  if (capDisabled !== undefined) {
    policy.disabledTools = [...new Set([...(policy.disabledTools ?? []), ...capDisabled])];
  }
  const capPacks = stringsOf(caps.packs) ?? stringsOf(caps.allowedPacks);
  if (capPacks !== undefined) {
    policy.allowedPacks = intersectNames(policy.allowedPacks, capPacks);
  }
  const capPermissions = permissionsOf(caps.permissions);
  if (capPermissions !== undefined) {
    policy.permissions = { ...(policy.permissions ?? {}), ...capPermissions };
  }
}

function workflowStepPolicyOf(thread: ThreadRecord): WorkflowStepThreadPolicy | undefined {
  if (!isHiddenThreadKind(thread.kind)) {
    return undefined;
  }
  const raw = thread.metadata.workflowStep;
  if (!isRecord(raw)) {
    return undefined;
  }
  const policy: WorkflowStepThreadPolicy = {};
  const tools = stringsOf(raw.tools);
  if (tools !== undefined) {
    policy.tools = tools;
  }
  const disabledTools = stringsOf(raw.disabledTools);
  if (disabledTools !== undefined) {
    policy.disabledTools = disabledTools;
  }
  const allowedPacks = stringsOf(raw.allowedPacks);
  if (allowedPacks !== undefined) {
    policy.allowedPacks = allowedPacks;
  }
  applyCapabilities(policy, raw.capabilities);
  const permissions = permissionsOf(raw.permissions);
  if (permissions !== undefined) {
    policy.permissions = permissions;
  }
  return policy;
}

function applyToolAllowlist(agentDef: AgentDefinition, tools: string[]): AgentDefinition {
  const requested = new Set(tools);
  return {
    ...agentDef,
    tools:
      agentDef.tools === undefined ? tools : agentDef.tools.filter((name) => requested.has(name)),
  };
}

function applyDisabledTools(agentDef: AgentDefinition, disabledTools: string[]): AgentDefinition {
  if (disabledTools.length === 0) {
    return agentDef;
  }
  return {
    ...agentDef,
    disallowedTools: [...new Set([...(agentDef.disallowedTools ?? []), ...disabledTools])],
  };
}

function applyAllowedPacks(agentDef: AgentDefinition, allowedPacks: string[]): AgentDefinition {
  const allowed = new Set(allowedPacks);
  const packs = agentDef.packs ? { ...agentDef.packs } : undefined;
  const declarations = agentDef.packDeclarations ? { ...agentDef.packDeclarations } : undefined;
  for (const name of Object.keys(packs ?? {})) {
    if (!allowed.has(name)) {
      (packs as Record<string, unknown>)[name] = null;
    }
  }
  for (const name of Object.keys(declarations ?? {})) {
    if (!allowed.has(name)) {
      (declarations as Record<string, unknown>)[name] = null;
    }
  }
  return {
    ...agentDef,
    ...(packs !== undefined ? { packs } : {}),
    ...(declarations !== undefined ? { packDeclarations: declarations } : {}),
  };
}

export function applyWorkflowStepThreadPolicy(
  agentDef: AgentDefinition,
  thread: ThreadRecord,
): {
  agentDef: AgentDefinition;
  permissions?: PermissionMap;
} {
  const policy = workflowStepPolicyOf(thread);
  if (policy === undefined) {
    return { agentDef };
  }
  let next = agentDef;
  if (policy.tools !== undefined) {
    next = applyToolAllowlist(next, policy.tools);
  }
  if (policy.disabledTools !== undefined) {
    next = applyDisabledTools(next, policy.disabledTools);
  }
  if (policy.allowedPacks !== undefined) {
    next = applyAllowedPacks(next, policy.allowedPacks);
  }
  return { agentDef: next, ...(policy.permissions ? { permissions: policy.permissions } : {}) };
}

export function narrowPermissions(base: PermissionMap, requested: PermissionMap): PermissionMap {
  const out = toolPoliciesOf(base);
  for (const [key, gate] of Object.entries(requested)) {
    if (isToolPolicyKey(key)) {
      out[key] = narrowedGate(out[key] ?? 'ask', gate);
    }
  }
  return out;
}

function toolPoliciesOf(map: PermissionMap): PermissionMap {
  const out: PermissionMap = {};
  for (const [key, gate] of Object.entries(map)) {
    if (isToolPolicyKey(key)) {
      out[key] = gate;
    }
  }
  return out;
}

function narrowedGate(current: PermissionGate, requested: PermissionGate): PermissionGate {
  const severity = { allow: 0, ask: 1, deny: 2 } as const;
  if (requested === 'deny') {
    return 'deny';
  }
  if (requested === 'allow') {
    // Workflow agent steps have no interactive approval channel: an explicit
    // node allow pre-approves an ask gate, but can never override deny.
    return current === 'deny' ? 'deny' : 'allow';
  }
  return severity[requested] >= severity[current] ? requested : current;
}
