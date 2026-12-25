import { isToolActionPermissionKey, toolActionPermissionKey } from '../domain/tool-actions.ts';
import type { PermissionGate, PermissionMap } from '../ports/permissions.ts';
import { DEFAULT_PERMISSIONS } from '../ports/permissions.ts';
export function resolvePermissions(
  toolOperations: string[],
  callMap?: PermissionMap,
  sessionMap?: PermissionMap,
  runtimeMap?: PermissionMap,
): PermissionMap {
  const base: PermissionMap = {};
  for (const op of toolOperations) {
    const gate: PermissionGate =
      callMap?.[op] ?? sessionMap?.[op] ?? runtimeMap?.[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    base[op] = gate;
  }
  for (const key of toolActionKeysOf(callMap, sessionMap, runtimeMap)) {
    const gate: PermissionGate =
      callMap?.[key] ?? sessionMap?.[key] ?? runtimeMap?.[key] ?? DEFAULT_PERMISSIONS[key] ?? 'ask';
    base[key] = gate;
  }
  return base;
}
function toolActionKeysOf(...maps: Array<PermissionMap | undefined>): string[] {
  const keys = new Set<string>();
  for (const map of maps) {
    for (const key of Object.keys(map ?? {})) {
      if (isToolActionPermissionKey(key)) {
        keys.add(key);
      }
    }
  }
  return [...keys];
}
export function checkPermission(
  permissions: PermissionMap,
  operations: string[],
): {
  allowed: boolean;
  gate: PermissionGate;
  operation?: string;
} {
  for (const op of operations) {
    const gate = permissions[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    if (gate === 'deny') {
      return { allowed: false, gate: 'deny', operation: op };
    }
    if (gate === 'ask') {
      return { allowed: false, gate: 'ask', operation: op };
    }
  }
  return { allowed: true, gate: 'allow' };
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
export function resolvePermissionCheck(input: {
  permissions: PermissionMap;
  operations?: readonly string[];
  actionPolicy?: ToolActionPolicy;
  gateAllowedByRule?: boolean;
}): {
  allowed: boolean;
  gate: PermissionGate;
  operation?: string;
} {
  const operationCheck = checkPermission(input.permissions, [...(input.operations ?? [])]);
  if (input.actionPolicy === undefined) {
    if (input.gateAllowedByRule === true && operationCheck.gate === 'ask') {
      return { allowed: true, gate: 'allow' };
    }
    return operationCheck;
  }
  if (input.actionPolicy.gate === 'deny') {
    return { allowed: false, gate: 'deny', operation: input.actionPolicy.key };
  }
  if (operationCheck.gate === 'deny') {
    return operationCheck;
  }
  if (input.actionPolicy.gate === 'ask') {
    return { allowed: false, gate: 'ask', operation: input.actionPolicy.key };
  }
  return { allowed: true, gate: 'allow' };
}
const GATE_SEVERITY: Record<PermissionGate, number> = { allow: 0, ask: 1, deny: 2 };
export function intersectPermissions(a: PermissionMap, b: PermissionMap): PermissionMap {
  const ops = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: PermissionMap = {};
  for (const op of ops) {
    if (isToolActionPermissionKey(op)) {
      const left = a[op];
      const right = b[op];
      if (left === undefined) {
        if (right !== undefined) {
          out[op] = right;
        }
        continue;
      }
      if (right === undefined) {
        out[op] = left;
        continue;
      }
      out[op] = GATE_SEVERITY[left] >= GATE_SEVERITY[right] ? left : right;
      continue;
    }
    const ga = a[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    const gb = b[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    out[op] = GATE_SEVERITY[ga] >= GATE_SEVERITY[gb] ? ga : gb;
  }
  return out;
}
export function childPermissions(input: {
  grant?: PermissionMap;
  childDef?: PermissionMap;
  parent?: PermissionMap;
}): PermissionMap {
  const parentMap = input.parent ?? DEFAULT_PERMISSIONS;
  const childMap = input.childDef ?? {};
  const out: PermissionMap = {};
  const ops = new Set([
    ...Object.keys(DEFAULT_PERMISSIONS),
    ...Object.keys(parentMap),
    ...Object.keys(childMap),
  ]);
  for (const op of ops) {
    const parentGate = parentMap[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    const childGate = childMap[op];
    out[op] =
      childGate !== undefined && GATE_SEVERITY[childGate] > GATE_SEVERITY[parentGate]
        ? childGate
        : parentGate;
  }
  if (input.grant === undefined) {
    return out;
  }
  for (const [op, gate] of Object.entries(input.grant)) {
    const parentGate = parentMap[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    out[op] = GATE_SEVERITY[gate] >= GATE_SEVERITY[parentGate] ? gate : parentGate;
  }
  return out;
}
