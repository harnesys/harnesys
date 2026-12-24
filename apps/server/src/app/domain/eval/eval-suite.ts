import {
  EVAL_BUNDLED_PRESET_VERSION,
  EVAL_DEFAULT_CASE_ID,
  EVAL_MAX_REQUIREMENT_ITEM_CHARS,
  EVAL_MAX_REQUIREMENT_ITEMS,
  EVAL_MAX_SUITE_ARTIFACT_BYTES,
  EVAL_WORKSPACE_OWNER_MARKER,
  type EvalCase,
  type EvalCaseLimits,
  EvalCaseSchema,
  type EvalCaseWorkspace,
  EvalCaseWorkspaceSchema,
  type EvalJsonValue,
  EvalJsonValueSchema,
  type EvalPinnedSuite,
  EvalPinnedSuiteSchema,
  EvalPresetKeySchema,
  EvalRepeatCountSchema,
  type EvalSuiteArtifact,
  EvalSuiteArtifactSchema,
  type EvalSuiteDefinition,
  EvalSuiteDefinitionSchema,
  EvalSuiteIdSchema,
  type EvalSuiteRequirements,
  type EvalTurn,
  FORBIDDEN_RECORD_KEYS,
  resolveEvalCaseTurns,
  type WorkspaceRef,
} from '@harnesys/contracts';
import { evalContentHash } from './eval-hash.ts';
import { EvalLabValidation, EvalWorkspaceValidation } from './eval-lab.error.ts';
import { EVAL_RUN_TIMEOUT_MS } from './eval-policy.ts';

export type {
  CreateEvalSuiteInput,
  CreateEvalSuiteVersionInput,
  EvalCase,
  EvalCaseLimits,
  EvalCaseWorkspace,
  EvalCriterion,
  EvalPinnedSuite,
  EvalScoringConfig,
  EvalSuite,
  EvalSuiteArtifact,
  EvalSuiteDefinition,
  EvalSuiteSummary,
  EvalSuiteVersion,
} from '@harnesys/contracts';

export type EvalSuitePinSource =
  | { kind: 'preset'; presetKey: string; version?: number }
  | { kind: 'suite'; suiteId: string; version: number; suiteKey?: string };

function assertNoForbiddenRecordKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertNoForbiddenRecordKeys(item, `${path}[${index}]`);
    });
    return;
  }
  if (typeof value !== 'object' || value === null) {
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_RECORD_KEYS.includes(key)) {
      throw new EvalLabValidation('forbidden_record_key', { key, path: `${path}.${key}` });
    }
    assertNoForbiddenRecordKeys((value as Record<string, unknown>)[key], `${path}.${key}`);
  }
}

function assertRequirementList(field: string, values: readonly string[] | undefined): void {
  if (values === undefined) {
    return;
  }
  if (values.length > EVAL_MAX_REQUIREMENT_ITEMS) {
    throw new EvalLabValidation('suite_requirements_invalid', {
      field,
      limit: EVAL_MAX_REQUIREMENT_ITEMS,
      count: values.length,
    });
  }
  const seen = new Set<string>();
  for (const [index, value] of values.entries()) {
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed !== value) {
      throw new EvalLabValidation('suite_requirements_invalid', { field, index });
    }
    if (value.length > EVAL_MAX_REQUIREMENT_ITEM_CHARS) {
      throw new EvalLabValidation('suite_requirements_invalid', {
        field,
        index,
        limit: EVAL_MAX_REQUIREMENT_ITEM_CHARS,
      });
    }
    if (seen.has(value)) {
      throw new EvalLabValidation('suite_requirements_invalid', {
        field,
        index,
        reason: 'duplicate_requirement',
      });
    }
    seen.add(value);
  }
}

export function assertSuiteRequirementsValid(requirements: EvalSuiteRequirements): void {
  assertRequirementList('tools', requirements.tools);
  assertRequirementList('skills', requirements.skills);
  assertRequirementList('runnerIds', requirements.runnerIds);
}

interface FixtureFileInput {
  path: string;
  content: string;
}

function assertFixtureFilesValid(files: readonly FixtureFileInput[]): void {
  for (const file of files) {
    if (file.path.split('/').includes(EVAL_WORKSPACE_OWNER_MARKER)) {
      throw new EvalWorkspaceValidation('workspace_fixture_reserved_path', { path: file.path });
    }
  }
}

function assertWorkspaceRefValid(ref: WorkspaceRef): void {
  if (ref.kind !== 'folder') {
    throw new EvalWorkspaceValidation('workspace_ref_unsupported', { kind: ref.kind });
  }
  if (ref.path.trim().length === 0 || ref.path.includes('\0')) {
    throw new EvalWorkspaceValidation('workspace_ref_path_invalid', { path: ref.path });
  }
}

export function assertCaseWorkspaceValid(workspace: EvalCaseWorkspace): EvalCaseWorkspace {
  const parsed = EvalCaseWorkspaceSchema.safeParse(workspace);
  if (!parsed.success) {
    throw new EvalWorkspaceValidation('case_workspace_invalid', { issues: parsed.error.issues });
  }
  if (parsed.data.kind === 'fixture') {
    assertFixtureFilesValid(parsed.data.files);
  } else if (parsed.data.kind === 'workspaceRef') {
    assertWorkspaceRefValid(parsed.data.ref);
  }
  return parsed.data;
}

function assertDefinitionRules(definition: EvalSuiteDefinition): void {
  assertSuiteRequirementsValid(definition.requirements);
  for (const item of definition.cases) {
    assertCaseWorkspaceValid(item.workspace);
  }
}

export function assertEvalSuiteDefinitionValid(
  definition: EvalSuiteDefinition,
): EvalSuiteDefinition {
  assertNoForbiddenRecordKeys(definition, '$');
  const parsed = EvalSuiteDefinitionSchema.safeParse(definition);
  if (!parsed.success) {
    throw new EvalLabValidation('suite_definition_invalid', { issues: parsed.error.issues });
  }
  assertDefinitionRules(parsed.data);
  return parsed.data;
}

function definitionJson(definition: EvalSuiteDefinition): EvalJsonValue {
  const parsed = EvalSuiteDefinitionSchema.safeParse(definition);
  if (!parsed.success) {
    throw new EvalLabValidation('suite_definition_invalid', { issues: parsed.error.issues });
  }
  const json = EvalJsonValueSchema.safeParse(parsed.data);
  if (!json.success) {
    throw new EvalLabValidation('suite_definition_invalid', { issues: json.error.issues });
  }
  return json.data;
}

export function evalSuiteHash(definition: EvalSuiteDefinition): string {
  return evalContentHash(definitionJson(definition));
}

export function pinSuiteDefinition(
  definition: EvalSuiteDefinition,
  source: EvalSuitePinSource,
): EvalPinnedSuite {
  const validDefinition = assertEvalSuiteDefinitionValid(definition);
  const hash = evalSuiteHash(validDefinition);
  if (source.kind === 'preset') {
    const key = EvalPresetKeySchema.safeParse(source.presetKey);
    if (!key.success) {
      throw new EvalLabValidation('suite_pin_source_invalid', { field: 'presetKey' });
    }
    if (source.version !== undefined && source.version !== EVAL_BUNDLED_PRESET_VERSION) {
      throw new EvalLabValidation('preset_version_mismatch', {
        presetKey: source.presetKey,
        requestedVersion: source.version,
        currentVersion: EVAL_BUNDLED_PRESET_VERSION,
      });
    }
    return EvalPinnedSuiteSchema.parse({
      suiteKey: source.presetKey,
      suiteId: null,
      version: EVAL_BUNDLED_PRESET_VERSION,
      hash,
      definition: validDefinition,
    });
  }
  const suiteId = EvalSuiteIdSchema.safeParse(source.suiteId);
  if (!suiteId.success) {
    throw new EvalLabValidation('suite_pin_source_invalid', { field: 'suiteId' });
  }
  if (!Number.isSafeInteger(source.version) || source.version < 1) {
    throw new EvalLabValidation('suite_pin_source_invalid', { field: 'version' });
  }
  const suiteKey = source.suiteKey ?? source.suiteId;
  if (suiteKey.trim().length === 0 || suiteKey.length > 120) {
    throw new EvalLabValidation('suite_pin_source_invalid', { field: 'suiteKey' });
  }
  return EvalPinnedSuiteSchema.parse({
    suiteKey,
    suiteId: source.suiteId,
    version: source.version,
    hash,
    definition: validDefinition,
  });
}

export function assertPinnedSuiteValid(pinned: EvalPinnedSuite): void {
  const parsed = EvalPinnedSuiteSchema.safeParse(pinned);
  if (!parsed.success) {
    throw new EvalLabValidation('suite_snapshot_invalid', { issues: parsed.error.issues });
  }
  assertNoForbiddenRecordKeys(parsed.data.definition, '$.definition');
  assertDefinitionRules(parsed.data.definition);
  const actual = evalSuiteHash(parsed.data.definition);
  if (actual !== parsed.data.hash) {
    throw new EvalLabValidation('suite_hash_mismatch', {
      expected: parsed.data.hash,
      actual,
    });
  }
}

export function assertNoCommandCriteria(definition: EvalSuiteDefinition): void {
  for (const item of definition.cases) {
    for (const criterion of item.criteria) {
      if (criterion.kind === 'command') {
        throw new EvalLabValidation('import_command_criteria_forbidden', {
          caseId: item.id,
          criterionId: criterion.id,
        });
      }
    }
  }
}

export function assertSuiteArtifactSize(rawJson: string): void {
  const bytes = new TextEncoder().encode(rawJson).length;
  if (bytes > EVAL_MAX_SUITE_ARTIFACT_BYTES) {
    throw new EvalLabValidation('suite_artifact_too_large', {
      limit: EVAL_MAX_SUITE_ARTIFACT_BYTES,
      bytes,
    });
  }
}

export function assertSuiteArtifactImportValid(
  artifact: EvalSuiteArtifact,
  rawJson?: string,
): void {
  if (rawJson !== undefined) {
    assertSuiteArtifactSize(rawJson);
  }
  assertNoForbiddenRecordKeys(artifact, '$');
  const parsed = EvalSuiteArtifactSchema.safeParse(artifact);
  if (!parsed.success) {
    throw new EvalLabValidation('suite_artifact_invalid', { issues: parsed.error.issues });
  }
  const serialized = JSON.stringify(parsed.data);
  assertSuiteArtifactSize(serialized);
  assertEvalSuiteDefinitionValid(parsed.data.definition);
  assertNoCommandCriteria(parsed.data.definition);
}

export function resolveEffectiveSuiteCases(
  suite: EvalPinnedSuite | null,
  fallbackPrompt: string,
): EvalCase[] {
  if (suite !== null) {
    return [...suite.definition.cases];
  }
  const parsed = EvalCaseSchema.safeParse({
    id: 'default',
    title: 'Default',
    prompt: fallbackPrompt,
    workspace: { kind: 'none' },
    criteria: [],
    tags: [],
  });
  if (!parsed.success) {
    throw new EvalLabValidation('default_case_invalid', { issues: parsed.error.issues });
  }
  return [{ ...parsed.data, id: EVAL_DEFAULT_CASE_ID }];
}

/**
 * Display/storage text for a case's conversation. Single-prompt cases keep
 * their exact prompt; multi-turn cases are joined with blank lines so stored
 * run prompts and judge inputs keep every turn.
 */
export function promptTextOfEvalTurns(turns: readonly EvalTurn[]): string {
  return turns.map((turn) => turn.text).join('\n\n');
}

export function evalCasePromptText(item: Pick<EvalCase, 'prompt' | 'turns'>): string {
  return promptTextOfEvalTurns(resolveEvalCaseTurns(item));
}

export function resolveEffectiveRepeatCount(
  suite: EvalPinnedSuite | null,
  requested?: number,
): number {
  if (requested !== undefined) {
    const parsed = EvalRepeatCountSchema.safeParse(requested);
    if (!parsed.success) {
      throw new EvalLabValidation('repeat_count_out_of_range', { issues: parsed.error.issues });
    }
    return parsed.data;
  }
  return suite === null ? 1 : suite.definition.defaultRepeats;
}

export function resolveEvalCaseTimeoutMs(
  limits: EvalCaseLimits | null | undefined,
  remainingMs?: number | null,
): number {
  const candidates = [EVAL_RUN_TIMEOUT_MS];
  if (limits?.maxWallTimeMs !== undefined) {
    candidates.push(limits.maxWallTimeMs);
  }
  if (remainingMs !== undefined && remainingMs !== null) {
    candidates.push(remainingMs);
  }
  return Math.max(0, Math.floor(Math.min(...candidates)));
}
