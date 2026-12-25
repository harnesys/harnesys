import type { PermissionGate, PermissionMap } from 'harnesys';
import {
  parseToolActionPermissionKey,
  toolActionNames,
  toolActionPermissionKey,
  toolActionSchemaIsDynamic,
} from 'harnesys/domain';
import { isPermissionGate, toolPermissionsOf } from '@/shared/lib/tool-policy';

export interface ToolActionSpec {
  name: string;
  /** Catalog default gate for this action; fallback when no explicit policy inherits it. */
  defaultGate?: PermissionGate;
}

export interface ToolPolicyState {
  policyKey: string;
  /** Explicit policy from the agent permission map, if any. */
  explicit: PermissionGate | undefined;
  /** Explicit tool policy when present, otherwise the catalog tool default. */
  effective: PermissionGate;
  derived: boolean;
}

export interface ToolActionPolicyRow {
  name: string;
  policyKey: string;
  /** Explicit policy from the agent permission map, if any. */
  explicit: PermissionGate | undefined;
  /** Explicit action policy, else explicit tool policy, else action/tool default gate. */
  effective: PermissionGate;
  derived: boolean;
}

interface CatalogActionLike {
  inputSchema?: Record<string, unknown>;
  defaultGate?: string;
  actions?: ReadonlyArray<{ name: string; defaultGate?: string; operations?: string[] }>;
}

export interface ToolActionInfo {
  actions: ToolActionSpec[];
  dynamicActions: boolean;
  defaultGate: PermissionGate;
}

export function toolDefaultGateOf(tool: object): PermissionGate {
  const raw = (tool as { defaultGate?: unknown }).defaultGate;
  return isPermissionGate(raw) ? raw : 'allow';
}

export function toolActionInfosOf(
  tools: readonly (CatalogActionLike & { name: string })[],
): Map<string, ToolActionInfo> {
  const infos = new Map<string, ToolActionInfo>();
  for (const tool of tools) {
    infos.set(tool.name, {
      actions: toolActionsOf(tool),
      dynamicActions: toolHasDynamicAction(tool),
      defaultGate: toolDefaultGateOf(tool),
    });
  }
  return infos;
}

export function toolActionsOf(tool: CatalogActionLike): ToolActionSpec[] {
  if (tool.actions && tool.actions.length > 0) {
    return tool.actions.map((action) => ({
      name: action.name,
      ...(isPermissionGate(action.defaultGate) ? { defaultGate: action.defaultGate } : {}),
    }));
  }
  return toolActionNames(tool.inputSchema).map((name) => ({ name }));
}

export function toolHasDynamicAction(tool: CatalogActionLike): boolean {
  return toolActionSchemaIsDynamic(tool.inputSchema);
}

export function toolPolicyKey(toolName: string): string {
  return `tool:${toolName}`;
}

function explicitGate(
  permissions: PermissionMap | null | undefined,
  key: string,
): PermissionGate | undefined {
  const raw = permissions?.[key];
  return isPermissionGate(raw) ? raw : undefined;
}

export function toolPolicyState(input: {
  toolName: string;
  permissions: PermissionMap | null | undefined;
  defaultGate?: PermissionGate | string;
}): ToolPolicyState {
  const policyKey = toolPolicyKey(input.toolName);
  const explicit = explicitGate(input.permissions, policyKey);
  const effective = explicit ?? (isPermissionGate(input.defaultGate) ? input.defaultGate : 'allow');
  return { policyKey, explicit, effective, derived: explicit === undefined };
}

export function toolEffectiveGate(input: {
  toolName: string;
  permissions: PermissionMap | null | undefined;
  defaultGate?: PermissionGate | string;
}): PermissionGate {
  return toolPolicyState(input).effective;
}

export function toolActionPolicyRows(input: {
  toolName: string;
  actions: readonly ToolActionSpec[];
  permissions: PermissionMap | null | undefined;
  /** Tool-level catalog default used when neither action nor tool policy is explicit. */
  defaultGate?: PermissionGate | string;
  /** Merge explicit `tool:<name>:<action>` keys for free-form action schemas. */
  dynamic?: boolean;
}): ToolActionPolicyRow[] {
  const toolExplicit = explicitGate(input.permissions, toolPolicyKey(input.toolName));
  const toolDefault = isPermissionGate(input.defaultGate) ? input.defaultGate : 'allow';
  const rows = input.actions.map((action) => {
    const policyKey = toolActionPermissionKey(input.toolName, action.name);
    const explicit = explicitGate(input.permissions, policyKey);
    const effective =
      explicit ??
      toolExplicit ??
      (isPermissionGate(action.defaultGate) ? action.defaultGate : toolDefault);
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
    if (!isPermissionGate(raw)) {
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

export function setToolPolicy(
  permissions: PermissionMap | null | undefined,
  toolName: string,
  gate: PermissionGate,
): PermissionMap {
  return {
    ...toolPermissionsOf(permissions),
    [toolPolicyKey(toolName)]: gate,
  };
}

export function setToolActionPolicy(
  permissions: PermissionMap | null | undefined,
  toolName: string,
  action: string,
  gate: PermissionGate,
): PermissionMap {
  return {
    ...toolPermissionsOf(permissions),
    [toolActionPermissionKey(toolName, action)]: gate,
  };
}
