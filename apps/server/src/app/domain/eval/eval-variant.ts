import {
  type EvalJsonValue,
  EvalJsonValueSchema,
  type EvalPromotionTargetKind,
  type EvalVariantDiffChange,
  type EvalVariantPatch,
  EvalVariantPatchSchema,
  type EvalVariantSnapshot,
  EvalVariantSnapshotSchema,
  type EvalVariantSourceKind,
} from '@harnesys/contracts';
import { canonicalToolNames, primaryModelRefOfGraph } from 'harnesys';
import type { AgentRecord } from '../agent/agent.ts';
import { canonicalJson, evalContentHash } from './eval-hash.ts';
import { EvalLabValidation } from './eval-lab.error.ts';
import {
  applyPrimaryModelToConfig,
  assertSnapshotConfigValid,
  assertSnapshotRunnable,
  harnessEngineOfConfig,
  variantGraphOfConfig,
} from './eval-variant-config.ts';

export type {
  EvalPromotion,
  EvalPromotionTargetKind,
  EvalVariant,
  EvalVariantDiff,
  EvalVariantDiffChange,
  EvalVariantPatch,
  EvalVariantSnapshot,
  EvalVariantSourceKind,
  EvalVariantView,
} from '@harnesys/contracts';

export interface InsertEvalVariantInput {
  id: string;
  name: string;
  hash: string;
  sourceKind: EvalVariantSourceKind;
  sourceAgentId: string | null;
  baseVariantId: string | null;
  patch: EvalVariantPatch | null;
  snapshot: EvalVariantSnapshot;
  createdByUserId: string;
  createdAt: string;
}

export interface EvalVariantFilter {
  sourceAgentId?: string;
  sourceKind?: EvalVariantSourceKind;
}

export interface EvalPromotionInput {
  id: string;
  variantId: string;
  targetKind: EvalPromotionTargetKind;
  targetAgentId: string | null;
  createdAgentId: string | null;
  promotedByUserId: string;
  createdAt: string;
}

export function baseEvalVariantSnapshot(): EvalVariantSnapshot {
  return EvalVariantSnapshotSchema.parse({
    instructions: '',
    role: 'Operator',
    level: 'top',
    parentId: null,
    executionProfileId: null,
    defaultModeId: null,
    defaultWorkspaceRef: null,
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    budgetUsdDaily: null,
    config: {},
    hooks: [],
  });
}

export function snapshotOfAgent(agent: AgentRecord): EvalVariantSnapshot {
  const parsed = EvalVariantSnapshotSchema.safeParse({
    instructions: agent.instructions,
    role: agent.role,
    level: agent.level,
    parentId: agent.parentId,
    executionProfileId: agent.executionProfileId,
    defaultModeId: agent.defaultModeId,
    defaultWorkspaceRef: agent.defaultWorkspaceRef ?? null,
    sharedSourceIds: agent.sharedSourceIds,
    sourceLevels: agent.sourceLevels,
    secretNames: agent.secretNames,
    skills: agent.skills,
    mcpServers: agent.mcpServers,
    enabledPlugins: agent.enabledPlugins,
    budgetUsdDaily: agent.budgetUsdDaily,
    config: agent.config,
    hooks: agent.hooks,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: parsed.error.issues });
  }
  assertSnapshotConfigValid(parsed.data);
  return parsed.data;
}

function parsePatch(patch: EvalVariantPatch): EvalVariantPatch {
  const parsed = EvalVariantPatchSchema.safeParse(patch);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_patch_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function parseSnapshot(snapshot: EvalVariantSnapshot): EvalVariantSnapshot {
  const parsed = EvalVariantSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: parsed.error.issues });
  }
  assertSnapshotConfigValid(parsed.data);
  return parsed.data;
}

function applyConfigPatch(
  config: Record<string, EvalJsonValue>,
  patch: EvalVariantPatch,
): Record<string, EvalJsonValue> {
  const next = { ...config };
  for (const [key, value] of Object.entries(patch.configPatch ?? {})) {
    next[key] = value;
  }
  if (patch.packs !== undefined) {
    delete next.packs;
    delete next.capabilities;
    next.capabilitiesJson = structuredClone(patch.packs);
    next.capabilitiesExplicit = true;
  }
  if (patch.tools !== undefined) {
    const parsed = canonicalToolNames(patch.tools);
    if ('error' in parsed) {
      throw new EvalLabValidation('invalid_tools', { error: parsed.error });
    }
    delete next.tools;
    delete next.toolsJson;
    next.toolsJson = parsed.tools;
  }
  return next;
}

export function applyEvalVariantPatch(
  base: EvalVariantSnapshot,
  patch: EvalVariantPatch | null | undefined,
): EvalVariantSnapshot {
  const current = parseSnapshot(base);
  if (patch === null || patch === undefined) {
    return current;
  }
  const validated = parsePatch(patch);
  const patchedConfig = applyConfigPatch(structuredClone(current.config), validated);
  const config =
    validated.model === undefined
      ? patchedConfig
      : applyPrimaryModelToConfig(patchedConfig, validated.model);
  const next = {
    ...current,
    instructions: validated.instructions ?? current.instructions,
    role: validated.role ?? current.role,
    skills: validated.skills ? [...validated.skills] : [...current.skills],
    defaultModeId:
      validated.defaultModeId === undefined ? current.defaultModeId : validated.defaultModeId,
    budgetUsdDaily:
      validated.budgetUsdDaily === undefined ? current.budgetUsdDaily : validated.budgetUsdDaily,
    executionProfileId:
      validated.executionProfileId === undefined
        ? current.executionProfileId
        : validated.executionProfileId,
    defaultWorkspaceRef:
      validated.defaultWorkspaceRef === undefined
        ? current.defaultWorkspaceRef
        : validated.defaultWorkspaceRef,
    config,
  };
  return parseSnapshot(next);
}

export function assertVariantSnapshotRunnable(snapshot: EvalVariantSnapshot): void {
  const parsed = EvalVariantSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: parsed.error.issues });
  }
  assertSnapshotRunnable(parsed.data);
}

function snapshotToJson(snapshot: EvalVariantSnapshot): EvalJsonValue {
  const parsed = parseSnapshot(snapshot);
  const value = EvalJsonValueSchema.safeParse(parsed);
  if (!value.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: value.error.issues });
  }
  return value.data;
}

export function evalVariantHash(snapshot: EvalVariantSnapshot): string {
  return evalContentHash(snapshotToJson(snapshot));
}

export function assertVariantSnapshotHash(
  snapshot: EvalVariantSnapshot,
  expectedHash: string,
): void {
  const actual = evalVariantHash(snapshot);
  if (actual !== expectedHash) {
    throw new EvalLabValidation('variant_snapshot_hash_mismatch', {
      expected: expectedHash,
      actual,
    });
  }
}

function parseField(value: unknown): EvalJsonValue {
  const parsed = EvalJsonValueSchema.safeParse(value);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function sameValue(left: EvalJsonValue | undefined, right: EvalJsonValue | undefined): boolean {
  return canonicalJson(left ?? null) === canonicalJson(right ?? null);
}

function configChanges(
  baseConfig: Record<string, EvalJsonValue>,
  nextConfig: Record<string, EvalJsonValue>,
): EvalVariantDiffChange[] {
  const changes: EvalVariantDiffChange[] = [];
  const keys = [...new Set([...Object.keys(baseConfig), ...Object.keys(nextConfig)])].sort();
  for (const key of keys) {
    const before = baseConfig[key];
    const after = nextConfig[key];
    if (sameValue(before, after)) {
      continue;
    }
    let kind: 'added' | 'removed' | 'changed' = 'changed';
    if (before === undefined) {
      kind = 'added';
    } else if (after === undefined) {
      kind = 'removed';
    }
    changes.push({
      field: `config.${key}`,
      kind,
      ...(before === undefined ? {} : { before }),
      ...(after === undefined ? {} : { after }),
    });
  }
  return changes;
}

function modelChangeKind(
  before: EvalJsonValue,
  after: EvalJsonValue,
): 'added' | 'removed' | 'changed' {
  if (before === null) {
    return 'added';
  }
  if (after === null) {
    return 'removed';
  }
  return 'changed';
}

export function diffEvalVariantSnapshots(
  base: EvalVariantSnapshot,
  next: EvalVariantSnapshot,
): EvalVariantDiffChange[] {
  const left = parseSnapshot(base);
  const right = parseSnapshot(next);
  const changes: EvalVariantDiffChange[] = [];
  const fields = [
    'instructions',
    'role',
    'level',
    'parentId',
    'executionProfileId',
    'defaultModeId',
    'defaultWorkspaceRef',
    'sharedSourceIds',
    'sourceLevels',
    'secretNames',
    'skills',
    'mcpServers',
    'enabledPlugins',
    'budgetUsdDaily',
    'hooks',
  ] as const;
  for (const field of fields) {
    const before = parseField(left[field] as EvalJsonValue);
    const after = parseField(right[field] as EvalJsonValue);
    if (!sameValue(before, after)) {
      changes.push({ field, kind: 'changed', before, after });
    }
  }
  changes.push(...configChanges(left.config, right.config));
  const beforeModel = primaryModelFieldOf(left);
  const afterModel = primaryModelFieldOf(right);
  if (!sameValue(beforeModel, afterModel)) {
    changes.push({
      field: 'model',
      kind: modelChangeKind(beforeModel, afterModel),
      before: beforeModel,
      after: afterModel,
    });
  }
  return changes;
}

function primaryModelFieldOf(snapshot: EvalVariantSnapshot): EvalJsonValue {
  const harness = harnessEngineOfConfig(snapshot.config);
  if (harness !== null) {
    if (harness.model === undefined) {
      return null;
    }
    const [baseRaw, effort] = harness.model.split('#', 2);
    const base = baseRaw ?? harness.model;
    const slash = base.indexOf('/');
    if (slash <= 0 || slash >= base.length - 1) {
      return null;
    }
    return parseField({
      provider: base.slice(0, slash),
      model: base.slice(slash + 1),
      ...(effort !== undefined && effort.length > 0 ? { effort } : {}),
    });
  }
  const ref = primaryModelRefOfGraph(variantGraphOfConfig(snapshot.config));
  return ref === undefined ? null : parseField(ref);
}
