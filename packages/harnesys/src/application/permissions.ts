import {
  isToolPolicyKey,
  toolActionOf,
  toolActionPermissionKey,
  toolPermissionKey,
} from '../domain/tool-actions.ts';
import type { PermissionGate, PermissionMap } from '../ports/permissions.ts';
import { type ToolDefinition, toolOperationsFor, toolSideEffectFor } from '../ports/tools.ts';

const ALLOW_DEFAULT_OPERATIONS = new Set(['fs.read', 'read']);

function defaultGateForOperations(operations: readonly string[]): PermissionGate {
  return operations.every((op) => ALLOW_DEFAULT_OPERATIONS.has(op)) ? 'allow' : 'ask';
}

/**
 * Derived policy gate for a tool call when no explicit tool/action policy is stored.
 * Operation metadata wins when present; otherwise the resolved side effect decides.
 * Tools without metadata derive `allow`; built-in packs declare metadata for every tool.
 */
export function defaultGateForTool(def: ToolDefinition, input?: unknown): PermissionGate {
  const operations = toolOperationsFor(def, input);
  if (operations !== undefined && operations.length > 0) {
    return defaultGateForOperations(operations);
  }
  const sideEffect = toolSideEffectFor(def, input);
  if (sideEffect === undefined || sideEffect === 'read' || sideEffect === 'pure') {
    return 'allow';
  }
  return 'ask';
}

export interface EffectiveToolPolicy {
  gate: PermissionGate;
  key: string;
}

/**
 * Resolve the effective policy for one tool call: explicit action policy overrides explicit tool
 * policy, and an explicit tool-level policy overrides the derived default gate.
 */
export function effectiveToolPolicyGate(
  def: ToolDefinition,
  input: unknown,
  permissions: PermissionMap | undefined,
): EffectiveToolPolicy {
  const action = toolActionOf(def.input, input);
  const actionKey = action === undefined ? undefined : toolActionPermissionKey(def.name, action);
  const toolKey = toolPermissionKey(def.name);
  if (actionKey !== undefined) {
    const gate = permissions?.[actionKey];
    if (gate !== undefined) {
      return { gate, key: actionKey };
    }
  }
  const toolGate = permissions?.[toolKey];
  if (toolGate !== undefined) {
    return { gate: toolGate, key: toolKey };
  }
  return { gate: defaultGateForTool(def, input), key: actionKey ?? toolKey };
}

export function resolvePermissions(
  callMap?: PermissionMap,
  sessionMap?: PermissionMap,
  runtimeMap?: PermissionMap,
): PermissionMap {
  const out: PermissionMap = {};
  for (const key of policyKeysOf(callMap, sessionMap, runtimeMap)) {
    const gate = callMap?.[key] ?? sessionMap?.[key] ?? runtimeMap?.[key];
    if (gate !== undefined) {
      out[key] = gate;
    }
  }
  return out;
}

function policyKeysOf(...maps: Array<PermissionMap | undefined>): string[] {
  const keys = new Set<string>();
  for (const map of maps) {
    for (const key of Object.keys(map ?? {})) {
      if (isToolPolicyKey(key)) {
        keys.add(key);
      }
    }
  }
  return [...keys];
}

export interface ToolActionPolicy {
  key: string;
  gate: PermissionGate;
}

export function toolActionPolicyOf(
  permissions: PermissionMap | undefined,
  toolName: string,
  action: string | undefined,
): ToolActionPolicy | undefined {
  if (permissions === undefined || action === undefined) {
    return undefined;
  }
  const key = toolActionPermissionKey(toolName, action);
  const gate = permissions[key];
  return gate === undefined ? undefined : { key, gate };
}

/**
 * Validate a raw permission map: keys must be `tool:<toolName>` or `tool:<toolName>:<action>`,
 * values must be allow|ask|deny. Legacy operation keys are rejected.
 */
export function validateToolPolicyMap(
  raw: unknown,
  label = 'permissions',
): { map?: PermissionMap } | { error: string } {
  if (raw === undefined || raw === null) {
    return {};
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      error: `${label} must be an object mapping tool:<toolName> or tool:<toolName>:<action> to allow|ask|deny`,
    };
  }
  const map: PermissionMap = {};
  for (const [key, gate] of Object.entries(raw as Record<string, unknown>)) {
    if (!isToolPolicyKey(key)) {
      return {
        error: `${label}.${key} must be a tool permission key (tool:<toolName> or tool:<toolName>:<action>)`,
      };
    }
    if (gate !== 'allow' && gate !== 'ask' && gate !== 'deny') {
      return { error: `${label}.${key} must be allow|ask|deny` };
    }
    map[key] = gate;
  }
  return { map };
}

const GATE_SEVERITY: Record<PermissionGate, number> = { allow: 0, ask: 1, deny: 2 };

export function intersectPermissions(a: PermissionMap, b: PermissionMap): PermissionMap {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: PermissionMap = {};
  for (const key of keys) {
    if (!isToolPolicyKey(key)) {
      continue;
    }
    const left = a[key];
    const right = b[key];
    if (left === undefined) {
      if (right !== undefined) {
        out[key] = right;
      }
      continue;
    }
    if (right === undefined) {
      out[key] = left;
      continue;
    }
    out[key] = GATE_SEVERITY[left] >= GATE_SEVERITY[right] ? left : right;
  }
  return out;
}

export function childPermissions(input: {
  grant?: PermissionMap;
  childDef?: PermissionMap;
  parent?: PermissionMap;
}): PermissionMap {
  const parentMap = input.parent ?? {};
  const childMap = input.childDef ?? {};
  const out: PermissionMap = {};
  const keys = new Set([
    ...policyKeysOf(parentMap, childMap),
    ...Object.keys(input.grant ?? {}).filter(isToolPolicyKey),
  ]);
  for (const key of keys) {
    const parentGate = parentMap[key] ?? 'ask';
    const childGate = childMap[key];
    out[key] =
      childGate !== undefined && GATE_SEVERITY[childGate] > GATE_SEVERITY[parentGate]
        ? childGate
        : parentGate;
  }
  if (input.grant === undefined) {
    return out;
  }
  for (const [key, gate] of Object.entries(input.grant)) {
    if (!isToolPolicyKey(key)) {
      continue;
    }
    const parentGate = parentMap[key] ?? 'ask';
    out[key] = GATE_SEVERITY[gate] >= GATE_SEVERITY[parentGate] ? gate : parentGate;
  }
  return out;
}
