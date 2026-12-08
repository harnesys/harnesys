import type {
  CapabilitySet,
  PackToolInfo,
  ToolAvailability,
  ToolDefinition,
  ToolExposure,
  ToolState,
} from 'harnesys';
import { isOverrideDisabledReason, toolExplainOf } from 'harnesys';

const AVAILABILITY_STATES: Record<ToolAvailability, ToolState> = {
  available: 'available',
  deferred: 'granted-deferred',
  'owner-disabled': 'owner-disabled',
  'not-granted': 'not-granted',
  'permission-denied': 'permission-denied',
  'runtime-unavailable': 'runtime-unavailable',
  misconfigured: 'misconfigured',
};

function toolInfo(
  tool: ToolDefinition,
  fields: { exposure?: ToolExposure; source?: string; state?: ToolState } = {},
): PackToolInfo {
  const { exposure, source, state } = fields;
  return {
    name: tool.name,
    description: tool.description,
    ...(tool.sideEffect !== undefined ? { sideEffect: tool.sideEffect } : {}),
    ...(tool.operations !== undefined && tool.operations.length > 0
      ? { operations: tool.operations }
      : {}),
    ...(tool.interactive === true ? { interactive: true } : {}),
    ...(exposure !== undefined ? { exposure } : {}),
    ...(source !== undefined ? { source } : {}),
    ...(state !== undefined ? { state } : {}),
  };
}

function stateOf(set: CapabilitySet, name: string): ToolState | undefined {
  const entry = set.registry.get(name);
  if (entry !== undefined) {
    return entry.exposure === 'deferred' ? 'granted-deferred' : 'available';
  }
  const explain = toolExplainOf(set.explain, name);
  if (explain?.status === 'disabled' && isOverrideDisabledReason(explain.reason)) {
    return 'denied(override)';
  }
  if (explain?.status === 'denied-by-universe' && explain.source.startsWith('mcp:')) {
    return 'mcp-unavailable';
  }
  const availability = set.boundaries.tools.get(name);
  return availability === undefined ? undefined : AVAILABILITY_STATES[availability];
}

export function metaInfo(
  meta: { name: string; description: string },
  source: string,
  state: ToolState,
): PackToolInfo {
  return { name: meta.name, description: meta.description, source, state };
}

export function unattachedMcpToolInfo(tool: ToolDefinition, source: string): PackToolInfo {
  return toolInfo(tool, { source, state: 'mcp-unavailable' });
}

export function toolInfoOf(
  set: CapabilitySet,
  tool: ToolDefinition,
  fallbackSource: string,
): PackToolInfo {
  const entry = set.registry.get(tool.name);
  const explain = entry === undefined ? toolExplainOf(set.explain, tool.name) : undefined;
  const state = stateOf(set, tool.name);
  return toolInfo(tool, {
    ...(entry?.exposure !== undefined ? { exposure: entry.exposure } : {}),
    source: entry?.source ?? explain?.source ?? fallbackSource,
    ...(state !== undefined ? { state } : {}),
  });
}
