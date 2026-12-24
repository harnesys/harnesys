import type { EditableCase, EditableCriterion, EditableSuiteDraft } from './suite-draft-types';

const STORAGE_VERSION = 2;

interface StoredDraftEnvelope {
  version: number;
  draft: EditableSuiteDraft;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown, keys: readonly string[]): boolean {
  if (!isRecord(value)) {
    return false;
  }
  return keys.every((key) => typeof value[key] === 'string');
}

function isCriterion(value: unknown): value is EditableCriterion {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value.key !== 'string' || typeof value.id !== 'string') {
    return false;
  }
  if (typeof value.kind !== 'string') {
    return false;
  }
  return (
    Array.isArray(value.argv) &&
    isStringRecord(value, [
      'weight',
      'afterTurn',
      'value',
      'path',
      'sha256',
      'jsonSchema',
      'timeoutMs',
      'cwd',
      'maxSteps',
      'maxToolErrors',
      'maxWallTimeMs',
      'maxInputTokens',
      'maxOutputTokens',
      'maxCostUsd',
      'rubric',
      'minScore',
      'memoryKey',
      'memoryTextContains',
      'memoryScope',
      'memoryAtLeast',
      'memoryOp',
      'memoryCountValue',
    ]) &&
    typeof value.required === 'boolean' &&
    typeof value.caseSensitive === 'boolean' &&
    typeof value.trim === 'boolean'
  );
}

function isEditableTurn(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.key === 'string' &&
    value.role === 'user' &&
    typeof value.text === 'string'
  );
}

function isEditableCase(value: unknown): value is EditableCase {
  if (!isRecord(value)) {
    return false;
  }
  if (
    typeof value.key !== 'string' ||
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    (value.promptMode !== 'single' && value.promptMode !== 'turns') ||
    typeof value.prompt !== 'string' ||
    typeof value.memory !== 'string' ||
    typeof value.tags !== 'string' ||
    typeof value.workspaceKind !== 'string' ||
    typeof value.workspaceRefJson !== 'string'
  ) {
    return false;
  }
  if (
    !Array.isArray(value.fixtureFiles) ||
    !Array.isArray(value.criteria) ||
    !Array.isArray(value.turns) ||
    !value.turns.every(isEditableTurn)
  ) {
    return false;
  }
  if (!isStringRecord(value.limits, ['maxWallTimeMs', 'maxSteps', 'maxCostUsd'])) {
    return false;
  }
  return (
    value.fixtureFiles.every(
      (file) =>
        isRecord(file) &&
        typeof file.key === 'string' &&
        typeof file.path === 'string' &&
        typeof file.content === 'string' &&
        typeof file.executable === 'boolean',
    ) && value.criteria.every(isCriterion)
  );
}

function isEditableDraft(value: unknown): value is EditableSuiteDraft {
  if (!isRecord(value)) {
    return false;
  }
  if (
    typeof value.name !== 'string' ||
    typeof value.description !== 'string' ||
    typeof value.tags !== 'string' ||
    typeof value.defaultRepeats !== 'string' ||
    typeof value.memory !== 'string'
  ) {
    return false;
  }
  if (
    !isRecord(value.scoring) ||
    typeof value.scoring.passRule !== 'string' ||
    typeof value.scoring.passThreshold !== 'string' ||
    typeof value.scoring.judgeProviderId !== 'string' ||
    typeof value.scoring.judgeModelId !== 'string' ||
    !Array.isArray(value.scoring.precedence) ||
    !value.scoring.precedence.every((item) => typeof item === 'string')
  ) {
    return false;
  }
  if (
    !isRecord(value.requirements) ||
    typeof value.requirements.tools !== 'string' ||
    typeof value.requirements.skills !== 'string' ||
    typeof value.requirements.runnerIds !== 'string' ||
    typeof value.requirements.workspace !== 'boolean'
  ) {
    return false;
  }
  return Array.isArray(value.cases) && value.cases.every(isEditableCase);
}

export function suiteDraftStorageKey(orgId: string, suiteId: string | null): string {
  return `harnesys:eval-suite-draft:${orgId}:${suiteId ?? 'new'}`;
}

export function loadStoredSuiteDraft(key: string): EditableSuiteDraft | null {
  if (typeof sessionStorage === 'undefined') {
    return null;
  }
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION) {
      return null;
    }
    return isEditableDraft(parsed.draft) ? parsed.draft : null;
  } catch {
    return null;
  }
}

export function saveStoredSuiteDraft(key: string, draft: EditableSuiteDraft): void {
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  try {
    const envelope: StoredDraftEnvelope = { version: STORAGE_VERSION, draft };
    sessionStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // Storage may be unavailable or full; draft persistence is best-effort.
  }
}

export function clearStoredSuiteDraft(key: string): void {
  if (typeof sessionStorage === 'undefined') {
    return;
  }
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage failures.
  }
}
