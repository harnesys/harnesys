import { validateToolPolicyMap } from '../../application/permissions.ts';
import { validateToolGuardRules } from '../../domain/tool-guard.ts';
import type { AgentCatalogModel, AgentCatalogPatch } from '../../ports/agents-catalog.ts';

export interface AgentsUpdateInput {
  agentId?: unknown;
  name?: unknown;
  role?: unknown;
  instructions?: unknown;
  model?: unknown;
  status?: unknown;
  executionProfileId?: unknown;
  hooks?: unknown;
  maxStopAttempts?: unknown;
  config?: unknown;
  permissions?: unknown;
  guards?: unknown;
}

const PATCH_STRING_FIELDS = ['name', 'role', 'instructions'] as const;
const PATCH_PASSTHROUGH_FIELDS = ['hooks', 'config'] as const;
const PATCH_NULLABLE_STRING_FIELDS = ['status', 'executionProfileId'] as const;
const SUPPORTED_INPUT_KEYS = new Set([
  'agentId',
  ...PATCH_STRING_FIELDS,
  'model',
  'maxStopAttempts',
  ...PATCH_NULLABLE_STRING_FIELDS,
  ...PATCH_PASSTHROUGH_FIELDS,
  'permissions',
  'guards',
]);
const OWNER_ONLY_INPUT_KEYS: Record<string, string> = {
  packs: 'packs',
  packsJson: 'packs',
  capabilities: 'packs',
  capabilitiesJson: 'packs',
  capabilitiesExplicit: 'packs',
  graph: 'graph',
  graphJson: 'graph',
  modes: 'modes',
  modesJson: 'modes',
};
const JSON_FIELD_ALIASES: Record<string, string> = {
  permissionsJson: 'permissions',
  guardsJson: 'guards',
};

const CHANGE_SET_FIELDS: Record<string, string> = {
  tools: 'tools',
  toolsJson: 'tools',
  budget: 'budget',
  skills: 'skills',
  defaultModeId: 'modeId',
  mcpServers: 'mcpServers',
  enabledPlugins: 'enabledPlugins',
  sharedSourcePaths: 'sharedSourcePaths',
  sharedSourceIds: 'sharedSourcePaths',
  sourceLevels: 'sourceLevels',
  secretNames: 'secretNames',
};

function capabilityFieldError(key: string): string {
  const field = CHANGE_SET_FIELDS[key] ?? key;
  return `"${key}" is managed through agent_change_set now; call agent_change_set with { agentId, changes: { ${field}: ... }, reason } (self changes need self-administration enabled in your own settings, another agent needs its owner approval)`;
}

function ownerActionFieldError(key: string): string | null {
  if (key === 'parentId') {
    return '"parentId" is not changed through agents_manage action "update"; reparenting is an owner action in the project UI (agent_change_set covers capability changes only)';
  }
  if (key === 'budgetUsdDaily') {
    return '"budgetUsdDaily" is not changed through agents_manage action "update"; agent_change_set changes the run budget (changes.budget), and the daily USD cap is an owner setting in the project UI';
  }
  return null;
}

function unsupportedInputKeyError(key: string): string | null {
  const ownerAction = ownerActionFieldError(key);
  if (ownerAction !== null) {
    return ownerAction;
  }
  if (CHANGE_SET_FIELDS[key] !== undefined) {
    return capabilityFieldError(key);
  }
  const ownerField = OWNER_ONLY_INPUT_KEYS[key];
  if (ownerField !== undefined) {
    return `"${key}" is an owner-only config escape; use the project UI`;
  }
  const alias = JSON_FIELD_ALIASES[key];
  if (alias !== undefined) {
    return `"${key}" is not a patch field; pass ${alias} directly`;
  }
  if (!SUPPORTED_INPUT_KEYS.has(key)) {
    const supported = [...SUPPORTED_INPUT_KEYS].filter((name) => name !== 'agentId').join(', ');
    return `unknown field "${key}"; supported fields: ${supported}`;
  }
  return null;
}

function assertSupportedInputKeys(input: AgentsUpdateInput): string | null {
  for (const key of Object.keys(input)) {
    const error = unsupportedInputKeyError(key);
    if (error !== null) {
      return error;
    }
  }
  return null;
}

function collectPermissions(
  input: AgentsUpdateInput,
  patch: AgentCatalogPatch,
): { error: string } | null {
  if (input.permissions === undefined) {
    return null;
  }
  const parsed = validateToolPolicyMap(input.permissions);
  if ('error' in parsed) {
    return { error: parsed.error };
  }
  patch.permissions = parsed.map ?? {};
  return null;
}

function collectGuards(
  input: AgentsUpdateInput,
  patch: AgentCatalogPatch,
): { error: string } | null {
  if (input.guards === undefined) {
    return null;
  }
  const parsed = validateToolGuardRules(input.guards);
  if ('error' in parsed) {
    return { error: parsed.error };
  }
  patch.guards = parsed.rules;
  return null;
}

function collectModel(raw: unknown): { ref?: AgentCatalogModel } | { error: string } {
  if (raw === undefined) {
    return {};
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { error: 'model must be an object { provider, model }' };
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.provider !== 'string' || typeof rec.model !== 'string') {
    return { error: 'model must be an object { provider, model }' };
  }
  const ref: AgentCatalogModel = { provider: rec.provider, model: rec.model };
  if (rec.effort !== undefined) {
    if (typeof rec.effort !== 'string' || !rec.effort) {
      return { error: 'model.effort must be a non-empty string' };
    }
    ref.effort = rec.effort;
  }
  return { ref };
}

function collectPassthrough(
  input: AgentsUpdateInput,
  fields: Partial<AgentCatalogPatch>,
): { error: string } | null {
  for (const key of PATCH_PASSTHROUGH_FIELDS) {
    const value = input[key];
    if (value === undefined) {
      continue;
    }
    if (value === null || typeof value !== 'object') {
      return { error: `${key} must be an object or array` };
    }
    fields[key] = value as never;
  }
  return null;
}

function collectNullableStrings(
  input: AgentsUpdateInput,
  fields: Partial<AgentCatalogPatch>,
): { error: string } | null {
  for (const key of PATCH_NULLABLE_STRING_FIELDS) {
    const value = input[key];
    if (value === undefined) {
      continue;
    }
    if (value !== null && typeof value !== 'string') {
      return { error: `${key} must be a string or null` };
    }
    fields[key] = value as never;
  }
  return null;
}

function collectStringFields(
  input: AgentsUpdateInput,
  patch: AgentCatalogPatch,
): { error: string } | null {
  for (const key of PATCH_STRING_FIELDS) {
    const value = input[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'string' || !value) {
      return { error: `${key} must be a non-empty string` };
    }
    patch[key] = value;
  }
  return null;
}

export function collectPatch(
  input: AgentsUpdateInput,
): { patch: AgentCatalogPatch } | { error: string } {
  const unsupported = assertSupportedInputKeys(input);
  if (unsupported !== null) {
    return { error: unsupported };
  }
  const patch: AgentCatalogPatch = {};
  const strings = collectStringFields(input, patch);
  if (strings !== null) {
    return strings;
  }
  const model = collectModel(input.model);
  if ('error' in model) {
    return model;
  }
  if (model.ref !== undefined) {
    patch.model = model.ref;
  }
  const permissions = collectPermissions(input, patch);
  if (permissions !== null) {
    return permissions;
  }
  if (input.maxStopAttempts !== undefined) {
    if (
      typeof input.maxStopAttempts !== 'number' ||
      !Number.isInteger(input.maxStopAttempts) ||
      input.maxStopAttempts < 0
    ) {
      return { error: 'maxStopAttempts must be a non-negative integer' };
    }
    patch.maxStopAttempts = input.maxStopAttempts;
  }
  const guards = collectGuards(input, patch);
  if (guards !== null) {
    return guards;
  }
  const fields: Partial<AgentCatalogPatch> = {};
  const passthrough = collectPassthrough(input, fields) ?? collectNullableStrings(input, fields);
  if (passthrough !== null) {
    return passthrough;
  }
  Object.assign(patch, fields);
  return { patch };
}
