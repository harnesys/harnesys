import type { PermissionGate, PermissionMap } from 'harnesys';
import {
  DEFAULT_PERMISSIONS,
  parseToolActionPermissionKey,
  toolActionNames,
  toolActionPermissionKey,
  toolActionSchemaIsDynamic,
} from 'harnesys/domain';

export interface ToolActionSpec {
  name: string;
  /** Operations that gate this action; undefined when the catalog carries no metadata. */
  operations?: string[];
}

export interface ToolActionPolicyRow {
  name: string;
  policyKey: string;
  /** Explicit policy from the agent permission map, if any. */
  explicit: PermissionGate | undefined;
  /** Explicit policy when present, otherwise the derived operations/default gate. */
  effective: PermissionGate;
  derived: boolean;
}

interface CatalogActionLike {
  inputSchema?: Record<string, unknown>;
  actions?: ReadonlyArray<{ name: string; operations?: string[] }>;
}

export function toolActionsOf(tool: CatalogActionLike): ToolActionSpec[] {
  if (tool.actions && tool.actions.length > 0) {
    return tool.actions.map((action) => ({
      name: action.name,
      ...(action.operations === undefined ? {} : { operations: [...action.operations] }),
    }));
  }
  return toolActionNames(tool.inputSchema).map((name) => ({ name }));
}

export function toolHasDynamicAction(tool: CatalogActionLike): boolean {
  return toolActionSchemaIsDynamic(tool.inputSchema);
}

export function derivedActionGate(
  operations: readonly string[] | undefined,
  permissions: PermissionMap | null | undefined,
): PermissionGate {
  if (operations === undefined) {
    return 'allow';
  }
  let gate: PermissionGate = 'allow';
  for (const op of operations) {
    const value = permissions?.[op] ?? DEFAULT_PERMISSIONS[op] ?? 'ask';
    if (value === 'deny') {
      return 'deny';
    }
    if (value === 'ask') {
      gate = 'ask';
    }
  }
  return gate;
}

export function toolActionPolicyRows(input: {
  toolName: string;
  actions: readonly ToolActionSpec[];
  permissions: PermissionMap | null | undefined;
  /** Merge explicit `tool:<name>:<action>` keys for free-form action schemas. */
  dynamic?: boolean;
}): ToolActionPolicyRow[] {
  const rows = input.actions.map((action) => {
    const policyKey = toolActionPermissionKey(input.toolName, action.name);
    const raw = input.permissions?.[policyKey];
    const explicit =
      raw === 'allow' || raw === 'ask' || raw === 'deny' ? (raw as PermissionGate) : undefined;
    const effective =
      explicit ?? derivedActionGate(action.operations, input.permissions ?? undefined);
    return {
      name: action.name,
      policyKey,
      explicit,
      effective,
      derived: explicit === undefined,
    };
  });
  if (input.dynamic !== true) {
    return rows;
  }
  const known = new Set(rows.map((row) => row.name));
  const explicitDynamic: ToolActionPolicyRow[] = [];
  for (const [key, raw] of Object.entries(input.permissions ?? {})) {
    if (raw !== 'allow' && raw !== 'ask' && raw !== 'deny') {
      continue;
    }
    const parsed = parseToolActionPermissionKey(key);
    if (parsed === undefined || parsed.tool !== input.toolName || known.has(parsed.action)) {
      continue;
    }
    known.add(parsed.action);
    explicitDynamic.push({
      name: parsed.action,
      policyKey: key,
      explicit: raw,
      effective: raw,
      derived: false,
    });
  }
  explicitDynamic.sort((a, b) => a.name.localeCompare(b.name));
  return [...rows, ...explicitDynamic];
}

export function setToolActionPolicy(
  permissions: PermissionMap | null | undefined,
  toolName: string,
  action: string,
  gate: PermissionGate,
): PermissionMap {
  return {
    ...(permissions ?? {}),
    [toolActionPermissionKey(toolName, action)]: gate,
  };
}
