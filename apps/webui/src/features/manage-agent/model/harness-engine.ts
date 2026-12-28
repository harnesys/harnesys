import type {
  HarnessBuiltinTool,
  HarnessDriverInfo,
  HarnessDriverModelsResponse,
  HarnessDriverOptionField,
  HarnessDriverUnavailableReason,
  HarnessModelInfo,
} from '@harnesys/contracts';

export const CLAUDE_FALLBACK_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

const UNAVAILABLE_LABELS: Record<HarnessDriverUnavailableReason, string> = {
  binary_missing: 'Not installed',
  auth_missing: 'Sign-in required',
  version_unsupported: 'Unsupported version',
  failed: 'Driver unavailable',
};

export function harnessUnavailableLabel(
  reason: HarnessDriverUnavailableReason | undefined,
): string {
  return reason ? UNAVAILABLE_LABELS[reason] : 'Unavailable';
}

const EXECUTION_OPTION_PATTERN =
  /(model|effort|reason|mode|permission|sandbox|approval|tool|allow|deny|disallow|fallback|dir|path|command|binary|executable|agent|session|timeout|max|budget|turn|step|mcp|skill|plugin|hook|bare|env|network|trust|danger|write|read|variant|config)/i;

const COSMETIC_OPTION_PATTERN =
  /(theme|colou?r|layout|appearance|font|icon|logo|banner|status.?line|spinner|animation|decorat|cosmetic|show|hide|terminal.?ui|(^|[\s_-])(t?ui)([A-Z_-]|$))/i;

export function isExecutionRelevantHarnessOption(field: HarnessDriverOptionField): boolean {
  const text = `${field.key} ${field.label} ${field.description ?? ''}`;
  return !COSMETIC_OPTION_PATTERN.test(text) && EXECUTION_OPTION_PATTERN.test(text);
}

export const HARNESS_TOOL_POLICY_OPTION_KEYS = [
  'mcpToolsMode',
  'mcpTools',
  'mcpDenyTools',
  'builtinToolsMode',
  'builtinTools',
] as const;

const TOOL_POLICY_OPTION_KEY_SET = new Set<string>(HARNESS_TOOL_POLICY_OPTION_KEYS);

export function executionRelevantHarnessOptions(
  driver: Pick<HarnessDriverInfo, 'options'>,
): HarnessDriverOptionField[] {
  return driver.options.filter(
    (option) =>
      !TOOL_POLICY_OPTION_KEY_SET.has(option.key) && isExecutionRelevantHarnessOption(option),
  );
}

export type HarnessMcpToolsMode = 'agent' | 'selected' | 'none';
export type HarnessBuiltinToolsMode = 'default' | 'selected' | 'none';

export function harnessToolList(value: unknown): string[] {
  let raw: string[] = [];
  if (typeof value === 'string') {
    raw = value.split(/[,\s]+/);
  } else if (Array.isArray(value)) {
    raw = value.filter((entry): entry is string => typeof entry === 'string');
  }
  const out: string[] = [];
  for (const item of raw) {
    const trimmed = item.trim();
    if (trimmed.length > 0 && !out.includes(trimmed)) {
      out.push(trimmed);
    }
  }
  return out;
}

export function harnessMcpToolsMode(options: Record<string, unknown>): HarnessMcpToolsMode {
  const raw = options.mcpToolsMode;
  if (raw === 'agent' || raw === 'selected' || raw === 'none') {
    return raw;
  }
  return harnessToolList(options.mcpTools).length > 0 ? 'selected' : 'agent';
}

export function harnessBuiltinToolsMode(options: Record<string, unknown>): HarnessBuiltinToolsMode {
  const raw = options.builtinToolsMode;
  return raw === 'selected' || raw === 'none' ? raw : 'default';
}

export function activeHarnessBuiltinTools(
  driver: Pick<HarnessDriverInfo, 'builtinTools'> | null | undefined,
  options: Record<string, unknown>,
): HarnessBuiltinTool[] {
  const tools = driver?.builtinTools ?? [];
  if (tools.length === 0) {
    return [];
  }
  const mode = harnessBuiltinToolsMode(options);
  if (mode === 'default') {
    return tools;
  }
  const alwaysOn = tools.filter((tool) => tool.toggleable === false);
  if (mode === 'none') {
    return alwaysOn;
  }
  const selected = new Set(harnessToolList(options.builtinTools));
  return [
    ...alwaysOn,
    ...tools.filter((tool) => tool.toggleable !== false && selected.has(tool.id)),
  ];
}

export function activeHarnessMcpTools(
  options: Record<string, unknown>,
  available: readonly string[],
): string[] {
  const mode = harnessMcpToolsMode(options);
  if (mode === 'none') {
    return [];
  }
  const deny = new Set(harnessToolList(options.mcpDenyTools));
  if (mode === 'selected') {
    const selected = harnessToolList(options.mcpTools);
    return selected.filter((name) => !deny.has(name));
  }
  return available.filter((name) => !deny.has(name));
}

export interface HarnessToolOverlap {
  builtin: HarnessBuiltinTool;
  tools: string[];
}

export function harnessToolOverlaps(
  driver: Pick<HarnessDriverInfo, 'builtinTools'> | null | undefined,
  options: Record<string, unknown>,
  availableMcpTools: readonly string[],
): HarnessToolOverlap[] {
  const activeMcp = new Set(activeHarnessMcpTools(options, availableMcpTools));
  const overlaps: HarnessToolOverlap[] = [];
  for (const builtin of activeHarnessBuiltinTools(driver, options)) {
    const tools = (builtin.overlaps ?? []).filter((name) => activeMcp.has(name));
    if (tools.length > 0) {
      overlaps.push({ builtin, tools });
    }
  }
  return overlaps;
}

export function harnessEffortsFor(
  driver: HarnessDriverInfo | null | undefined,
  model: HarnessModelInfo | null | undefined,
): string[] {
  const explicit = model?.efforts ?? [];
  if (explicit.length > 0) {
    return [...explicit];
  }
  if (driver?.id === 'claude') {
    return [...CLAUDE_FALLBACK_EFFORTS];
  }
  return [];
}

export function selectedHarnessModel(
  response: HarnessDriverModelsResponse | undefined,
  modelId: string,
): HarnessModelInfo | undefined {
  if (!response || !modelId) {
    return undefined;
  }
  return response.models.find((model) => model.id === modelId);
}

export function pruneHarnessOptions(
  options: Record<string, unknown> | null | undefined,
): Record<string, unknown> | undefined {
  if (!options) {
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    const cleaned = pruneOptionValue(value);
    if (cleaned !== undefined) {
      out[key] = cleaned;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function pruneOptionValue(value: unknown): unknown {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (Array.isArray(value)) {
    const cleaned = value
      .filter(
        (item) =>
          item !== undefined && item !== null && !(typeof item === 'string' && item.trim() === ''),
      )
      .map((item) => (typeof item === 'string' ? item.trim() : item));
    return cleaned.length > 0 ? cleaned : undefined;
  }
  return value;
}
