import {
  CreateEvalSuiteBodySchema,
  CreateEvalSuiteVersionBodySchema,
  ForkEvalPresetBodySchema,
  ImportEvalSuiteBodySchema,
} from '@harnesys/contracts';
import type * as EvalLab from 'harnesys';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import {
  asToolJsonValue,
  compactPreset,
  compactSuiteSummary,
  EVAL_LAB_TOOL_MAX_PRESETS,
} from './eval-lab-tools.compact.ts';
import type { EvalLabToolContext } from './eval-lab-tools.service.context.ts';
import { positiveIntInRange, requireNonEmpty } from './eval-lab-tools.service.helpers.ts';

function suiteSummaryFromDefinition(
  suite: {
    id: string;
    name: string;
    description: string;
    sourceKind: 'custom' | 'imported';
    latestVersion: number;
    createdAt: string;
    updatedAt: string;
  },
  definition: { tags: string[]; cases: { criteria: { kind: string }[] }[] },
): EvalLab.EvalLabToolSuiteSummary {
  let requiresCommands = false;
  let requiresJudge = false;
  for (const item of definition.cases) {
    for (const criterion of item.criteria) {
      if (criterion.kind === 'command') {
        requiresCommands = true;
      }
      if (criterion.kind === 'judge') {
        requiresJudge = true;
      }
    }
  }
  return {
    id: suite.id,
    name: suite.name,
    description: suite.description.slice(0, 1000),
    sourceKind: suite.sourceKind,
    latestVersion: suite.latestVersion,
    caseCount: definition.cases.length,
    tags: definition.tags.slice(0, 20),
    requiresCommands,
    requiresJudge,
    createdAt: suite.createdAt,
    updatedAt: suite.updatedAt,
  };
}

export async function listPresetsOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabListPresetsInput,
): Promise<EvalLab.EvalLabListPresetsResult> {
  let tag: string | undefined;
  if (input.tag !== undefined) {
    if (typeof input.tag !== 'string') {
      throw new EvalLabValidation('tag_invalid');
    }
    tag = input.tag.trim();
    if (tag.length === 0 || tag.length > 64) {
      throw new EvalLabValidation('tag_invalid');
    }
  }
  const response = await ctx.listPresetsUseCase.execute({ orgId: scope.orgId });
  return {
    presets: response.items
      .filter((preset) => tag === undefined || preset.tags.includes(tag))
      .slice(0, EVAL_LAB_TOOL_MAX_PRESETS)
      .map(compactPreset),
  };
}

export async function getPresetOp(
  ctx: EvalLabToolContext,
  _scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabGetPresetInput,
): Promise<EvalLab.EvalLabGetPresetResult> {
  const presetKey = requireNonEmpty(input.presetKey, 'presetKey').trim();
  const preset = await ctx.getPresetUseCase.execute({ presetKey });
  return {
    ...compactPreset(preset),
    hash: preset.hash,
    definition: asToolJsonValue(preset.definition),
  };
}

export async function listSuitesOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
): Promise<EvalLab.EvalLabListSuitesResult> {
  const response = await ctx.listSuitesUseCase.execute({ orgId: scope.orgId });
  return { suites: response.items.map(compactSuiteSummary) };
}

export async function getSuiteOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabGetSuiteInput,
): Promise<EvalLab.EvalLabGetSuiteResult> {
  const suiteId = requireNonEmpty(input.suiteId, 'suiteId');
  const version =
    input.version === undefined
      ? undefined
      : positiveIntInRange(input.version, 'version', 1, 1_000_000);
  const response = await ctx.getSuiteUseCase.execute({
    orgId: scope.orgId,
    suiteId,
    ...(version === undefined ? {} : { version }),
  });
  const selectedVersion = version ?? response.suite.latestVersion;
  const row =
    response.versions.find((item) => item.version === selectedVersion) ?? response.versions.at(-1);
  if (row === undefined) {
    throw new EvalLabValidation('suite_version_not_found', { suiteId, version: selectedVersion });
  }
  return {
    suite: suiteSummaryFromDefinition(response.suite, row.definition),
    version: row.version,
    hash: row.hash,
    definition: asToolJsonValue(row.definition),
    availableVersions: response.versions.map((item) => item.version),
  };
}

export async function createSuiteOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabCreateSuiteInput,
): Promise<EvalLab.EvalLabCreateSuiteResult> {
  const principal = await ctx.principals.resolve(scope);
  const name = requireNonEmpty(input.name, 'name');
  const definition = input.definition as Record<string, unknown> | null;
  const definitionDescription =
    definition !== null &&
    typeof definition === 'object' &&
    typeof definition.description === 'string'
      ? definition.description
      : '';
  const parsed = CreateEvalSuiteBodySchema.safeParse({
    name,
    description: input.description ?? definitionDescription,
    definition: input.definition,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_body_invalid', { issues: parsed.error.issues });
  }
  const view = await ctx.createSuiteUseCase.execute({
    orgId: scope.orgId,
    principal,
    name: parsed.data.name,
    description: parsed.data.description,
    definition: parsed.data.definition,
  });
  await ctx.recordAudit(scope, 'eval.suite.created', view.id);
  return {
    suiteId: view.id,
    name: view.name,
    latestVersion: view.latestVersion,
    caseCount: parsed.data.definition.cases.length,
  };
}

export async function forkPresetOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabForkPresetInput,
): Promise<EvalLab.EvalLabCreateSuiteResult> {
  const principal = await ctx.principals.resolve(scope);
  const parsed = ForkEvalPresetBodySchema.safeParse({
    presetKey: requireNonEmpty(input.presetKey, 'presetKey'),
    name: requireNonEmpty(input.name, 'name'),
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_fork_invalid', { issues: parsed.error.issues });
  }
  const preset = await ctx.getPresetUseCase.execute({ presetKey: parsed.data.presetKey });
  const view = await ctx.forkPresetUseCase.execute({
    orgId: scope.orgId,
    principal,
    presetKey: parsed.data.presetKey,
    name: parsed.data.name,
  });
  await ctx.recordAudit(scope, 'eval.suite.forked', view.id);
  return {
    suiteId: view.id,
    name: view.name,
    latestVersion: view.latestVersion,
    caseCount: preset.definition.cases.length,
  };
}

export async function createSuiteVersionOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabCreateSuiteVersionInput,
): Promise<EvalLab.EvalLabCreateSuiteVersionResult> {
  const principal = await ctx.principals.resolve(scope);
  const suiteId = requireNonEmpty(input.suiteId, 'suiteId');
  const baseVersion = positiveIntInRange(input.baseVersion, 'baseVersion', 1, 1_000_000);
  const parsed = CreateEvalSuiteVersionBodySchema.safeParse({
    baseVersion,
    definition: input.definition,
  });
  if (!parsed.success) {
    throw new EvalLabValidation('suite_version_body_invalid', { issues: parsed.error.issues });
  }
  const version = await ctx.createSuiteVersionUseCase.execute({
    orgId: scope.orgId,
    suiteId,
    principal,
    baseVersion: parsed.data.baseVersion,
    definition: parsed.data.definition,
  });
  await ctx.recordAudit(scope, 'eval.suite.version_created', suiteId);
  return { suiteId, version: version.version, hash: version.hash };
}

export async function importSuiteOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabImportSuiteInput,
): Promise<EvalLab.EvalLabCreateSuiteResult> {
  const principal = await ctx.principals.resolve(scope);
  const parsed = ImportEvalSuiteBodySchema.safeParse(input.artifact);
  if (!parsed.success) {
    throw new EvalLabValidation('suite_import_invalid', { issues: parsed.error.issues });
  }
  const view = await ctx.importSuiteUseCase.execute({
    orgId: scope.orgId,
    principal,
    artifact: parsed.data,
  });
  await ctx.recordAudit(scope, 'eval.suite.imported', view.id);
  return {
    suiteId: view.id,
    name: view.name,
    latestVersion: view.latestVersion,
    caseCount: parsed.data.definition.cases.length,
  };
}

export async function exportSuiteOp(
  ctx: EvalLabToolContext,
  scope: EvalLab.CapabilityScope,
  input: EvalLab.EvalLabExportSuiteInput,
): Promise<EvalLab.EvalLabExportSuiteResult> {
  const suiteId = requireNonEmpty(input.suiteId, 'suiteId');
  const version =
    input.version === undefined
      ? undefined
      : positiveIntInRange(input.version, 'version', 1, 1_000_000);
  const artifact = await ctx.exportSuiteUseCase.execute({
    orgId: scope.orgId,
    suiteId,
    ...(version === undefined ? {} : { version }),
  });
  return { artifact: asToolJsonValue(artifact) };
}
