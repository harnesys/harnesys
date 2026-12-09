import type {
  CapabilitySet,
  PackToolInfo,
  ToolDefinition,
  ToolExposure,
  ToolState,
} from 'harnesys';
import { toolExplainOf, toolStateOfBoundary, toolStateOfExplain } from 'harnesys';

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
    ...(tool.group !== undefined ? { group: tool.group } : {}),
  };
}

function stateOf(set: CapabilitySet, name: string): ToolState | undefined {
  const entry = set.registry.get(name);
  if (entry !== undefined) {
    return entry.exposure === 'deferred' ? 'granted-deferred' : 'available';
  }
  const fromExplain = toolStateOfExplain(toolExplainOf(set.explain, name));
  if (fromExplain !== undefined) {
    return fromExplain;
  }
  const availability = set.boundaries.tools.get(name);
  return availability === undefined ? undefined : toolStateOfBoundary(availability);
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
