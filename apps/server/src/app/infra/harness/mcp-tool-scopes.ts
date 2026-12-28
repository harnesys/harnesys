import type { McpTokenScopes } from '../mcp-server/scoped-token.ts';

export const MAX_HARNESS_MCP_TOOL_SCOPE_ITEMS = 200;
const MAX_TOOL_NAME_LENGTH = 256;

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function parseToolList(raw: unknown): string[] | undefined {
  const candidates: string[] = [];
  if (typeof raw === 'string') {
    candidates.push(...raw.split(/[,\s]+/));
  } else if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        candidates.push(entry);
      }
    }
  } else {
    return undefined;
  }
  const tools: string[] = [];
  for (const candidate of candidates) {
    const name = candidate.trim();
    if (
      name.length === 0 ||
      name.length > MAX_TOOL_NAME_LENGTH ||
      hasControlCharacters(name) ||
      tools.includes(name)
    ) {
      continue;
    }
    tools.push(name);
    if (tools.length >= MAX_HARNESS_MCP_TOOL_SCOPE_ITEMS) {
      break;
    }
  }
  return tools.length > 0 ? tools : undefined;
}

export function mcpToolScopesFromOptions(
  options: Record<string, unknown> | undefined,
): McpTokenScopes | undefined {
  if (options === undefined) {
    return undefined;
  }
  const allowTools = parseToolList(options.mcpTools);
  const denyTools = parseToolList(options.mcpDenyTools);
  if (allowTools === undefined && denyTools === undefined) {
    return undefined;
  }
  return {
    ...(allowTools === undefined ? {} : { allowTools }),
    ...(denyTools === undefined ? {} : { denyTools }),
  };
}

export type HarnessMcpToolsMode = 'agent' | 'selected' | 'none';

function mcpToolsModeOf(options: Record<string, unknown>): HarnessMcpToolsMode {
  const raw = options.mcpToolsMode;
  if (raw === 'agent' || raw === 'selected' || raw === 'none') {
    return raw;
  }
  // Legacy configs with an explicit allowlist map to selected mode.
  return parseToolList(options.mcpTools) === undefined ? 'agent' : 'selected';
}

export interface HarnessMcpPolicy {
  include: boolean;
  scopes?: McpTokenScopes;
}

export function harnessMcpPolicyFromOptions(
  options: Record<string, unknown> | undefined,
): HarnessMcpPolicy {
  if (options === undefined) {
    return { include: true };
  }
  const mode = mcpToolsModeOf(options);
  const denyTools = parseToolList(options.mcpDenyTools);
  if (mode === 'none') {
    return { include: false };
  }
  if (mode === 'selected') {
    const allowTools = parseToolList(options.mcpTools);
    if (allowTools === undefined) {
      return { include: false };
    }
    return {
      include: true,
      scopes: {
        allowTools,
        ...(denyTools === undefined ? {} : { denyTools }),
      },
    };
  }
  return {
    include: true,
    ...(denyTools === undefined ? {} : { scopes: { denyTools } }),
  };
}

export type HarnessBuiltinToolsMode = 'default' | 'selected' | 'none';

export interface HarnessBuiltinToolPolicy {
  mode: HarnessBuiltinToolsMode;
  tools: string[];
}

export function builtinToolPolicyFromOptions(
  options: Record<string, unknown> | undefined,
): HarnessBuiltinToolPolicy {
  const raw = options?.builtinToolsMode;
  const mode: HarnessBuiltinToolsMode = raw === 'selected' || raw === 'none' ? raw : 'default';
  if (mode !== 'selected') {
    return { mode, tools: [] };
  }
  const tools = parseToolList(options?.builtinTools) ?? [];
  return { mode, tools };
}
