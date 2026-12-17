import {
  type AgentPublic,
  EVAL_MAX_PATCH_JSON_CHARS,
  EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS,
  type EvalJsonValue,
  EvalJsonValueSchema,
  type EvalVariantPatch,
  type EvalVariantSnapshot,
  type EvalVariantSourceKind,
  type EvalVariantView,
  isForbiddenEvalLabConfigKey,
} from '@harnesys/contracts';
import {
  agentModelRef,
  attachPatchModel,
  type EvalModelRef,
  modelRefText,
  variantModelRef,
} from '../../model/eval-model';
import { parseListField } from '../../model/list-field';
import { buildModelPatch, type ModelDraftFields, modelDraftFromRef } from './lab-model-patch';

export { parseListField };

export interface VariantPatchDraft extends ModelDraftFields {
  instructions: string;
  role: string;
  skills: string;
  tools: string;
  defaultModeId: string;
  executionProfileId: string;
  budgetUsdDaily: string;
  packsJson: string;
  configPatchJson: string;
}

export interface VariantBaseValues {
  instructions: string;
  role: string;
  skills: string[];
  tools: string[];
  defaultModeId: string | null;
  executionProfileId: string | null;
  budgetUsdDaily: number | null;
  model: EvalModelRef | null;
  modelText: string;
}

export interface VariantPatchResult {
  patch: EvalVariantPatch | undefined;
  error: string | null;
}

interface JsonRecordResult {
  ok: boolean;
  value: Record<string, EvalJsonValue>;
  error: string | null;
}

interface BudgetParseResult {
  value: number | null;
  changed: boolean;
  error: string | null;
}

function toolsFromSnapshot(snapshot: EvalVariantSnapshot): string[] {
  const raw = snapshot.config.toolsJson;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

export function baseValuesOfAgent(agent: AgentPublic): VariantBaseValues {
  const model = agentModelRef(agent);
  return {
    instructions: agent.instructions,
    role: agent.role,
    skills: [...agent.skills],
    tools: [...(agent.tools ?? [])],
    defaultModeId: agent.defaultModeId ?? null,
    executionProfileId: agent.executionProfileId ?? null,
    budgetUsdDaily: agent.budgetUsdDaily ?? null,
    model,
    modelText: modelRefText(model),
  };
}

export function baseValuesOfVariant(variant: EvalVariantView): VariantBaseValues {
  const snapshot = variant.snapshot;
  const model = variantModelRef(variant);
  return {
    instructions: snapshot.instructions,
    role: snapshot.role,
    skills: [...snapshot.skills],
    tools: toolsFromSnapshot(snapshot),
    defaultModeId: snapshot.defaultModeId,
    executionProfileId: snapshot.executionProfileId,
    budgetUsdDaily: snapshot.budgetUsdDaily,
    model,
    modelText: modelRefText(model),
  };
}

export function draftFromBaseValues(base: VariantBaseValues): VariantPatchDraft {
  return {
    ...modelDraftFromRef(base.model),
    instructions: base.instructions,
    role: base.role,
    skills: base.skills.join(', '),
    tools: base.tools.join(', '),
    defaultModeId: base.defaultModeId ?? '',
    executionProfileId: base.executionProfileId ?? '',
    budgetUsdDaily: base.budgetUsdDaily === null ? '' : String(base.budgetUsdDaily),
    packsJson: '{}',
    configPatchJson: '{}',
  };
}

export function baseVariantDraft(agent: AgentPublic): VariantPatchDraft {
  return draftFromBaseValues(baseValuesOfAgent(agent));
}

export function variantDraftFromVariant(variant: EvalVariantView): VariantPatchDraft {
  return draftFromBaseValues(baseValuesOfVariant(variant));
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function normalizeNullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseBudget(raw: string, base: number | null): BudgetParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null, changed: base !== null, error: null };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    return { value: null, changed: false, error: 'Daily budget must be a non-negative number' };
  }
  return { value, changed: value !== base, error: null };
}

function parseJsonRecord(raw: string, label: string): JsonRecordResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: {}, error: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, value: {}, error: `${label} must be valid JSON` };
  }
  const result = EvalJsonValueSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, value: {}, error: `${label} must contain valid JSON values` };
  }
  const value = result.data;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, value: {}, error: `${label} must be a JSON object` };
  }
  const forbidden = Object.keys(value).find(isForbiddenEvalLabConfigKey);
  if (forbidden) {
    return { ok: false, value: {}, error: `${label} contains forbidden key "${forbidden}"` };
  }
  return { ok: true, value, error: null };
}

export function buildVariantPatch(
  base: VariantBaseValues,
  draft: VariantPatchDraft,
): VariantPatchResult {
  if (draft.instructions.length > EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS) {
    return { patch: undefined, error: 'Instructions are too long' };
  }
  const modelResult = buildModelPatch(base.model, draft);
  if (modelResult.error) {
    return { patch: undefined, error: modelResult.error };
  }
  const patch: EvalVariantPatch = {};
  if (draft.instructions !== base.instructions) {
    patch.instructions = draft.instructions;
  }
  const role = draft.role.trim();
  if (role !== base.role) {
    if (role.length === 0) {
      return { patch: undefined, error: 'Role cannot be empty' };
    }
    patch.role = role;
  }
  const skills = parseListField(draft.skills);
  if (!sameList(skills, base.skills)) {
    patch.skills = skills;
  }
  const tools = parseListField(draft.tools);
  if (!sameList(tools, base.tools)) {
    patch.tools = tools;
  }
  const modeId = normalizeNullable(draft.defaultModeId);
  if (modeId !== base.defaultModeId) {
    patch.defaultModeId = modeId;
  }
  const profileId = normalizeNullable(draft.executionProfileId);
  if (profileId !== base.executionProfileId) {
    patch.executionProfileId = profileId;
  }
  const budget = parseBudget(draft.budgetUsdDaily, base.budgetUsdDaily);
  if (budget.error) {
    return { patch: undefined, error: budget.error };
  }
  if (budget.changed) {
    patch.budgetUsdDaily = budget.value;
  }
  const packs = parseJsonRecord(draft.packsJson, 'Packs');
  if (!packs.ok) {
    return { patch: undefined, error: packs.error };
  }
  if (Object.keys(packs.value).length > 0) {
    patch.packs = packs.value;
  }
  const configPatch = parseJsonRecord(draft.configPatchJson, 'Config patch');
  if (!configPatch.ok) {
    return { patch: undefined, error: configPatch.error };
  }
  if (Object.keys(configPatch.value).length > 0) {
    patch.configPatch = configPatch.value;
  }
  const result = modelResult.model ? attachPatchModel(patch, modelResult.model) : patch;
  if (Object.keys(result).length === 0) {
    return { patch: undefined, error: null };
  }
  if (JSON.stringify(result).length > EVAL_MAX_PATCH_JSON_CHARS) {
    return { patch: undefined, error: 'Patch is too large' };
  }
  return { patch: result, error: null };
}

export function shortHash(hash: string): string {
  return hash.length > 18 ? `${hash.slice(0, 18)}…` : hash;
}

export function variantSourceLabel(sourceKind: EvalVariantSourceKind): string {
  if (sourceKind === 'agent') {
    return 'Agent';
  }
  if (sourceKind === 'variant') {
    return 'Variant';
  }
  return 'Base';
}
