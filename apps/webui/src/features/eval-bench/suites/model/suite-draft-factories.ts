import type { EvalCriterion, EvalSuiteDefinition } from '@harnesys/contracts';
import type {
  EditableCase,
  EditableCriterion,
  EditableCriterionKind,
  EditableFixtureFile,
  EditableMemoryIsolation,
  EditableSuiteDraft,
  EditableTurn,
} from './suite-draft-types';

export const CRITERION_KIND_OPTIONS: Array<{ value: EditableCriterionKind; label: string }> = [
  { value: 'text_non_empty', label: 'Reply is not empty' },
  { value: 'text_contains', label: 'Reply contains text' },
  { value: 'text_not_contains', label: 'Reply does not contain text' },
  { value: 'text_equals', label: 'Reply equals text' },
  { value: 'final_json', label: 'Reply is valid JSON' },
  { value: 'file_exists', label: 'File exists' },
  { value: 'file_contains', label: 'File contains text' },
  { value: 'file_sha256', label: 'File matches SHA-256' },
  { value: 'file_changed', label: 'File changed' },
  { value: 'command', label: 'Command succeeds' },
  { value: 'limits', label: 'Resource limits met' },
  { value: 'judge', label: 'Judge rubric' },
  { value: 'memory_has', label: 'Memory has entry' },
  { value: 'memory_absent', label: 'Memory lacks entry' },
  { value: 'memory_count', label: 'Memory count' },
];

export function criterionKindLabel(kind: EditableCriterionKind): string {
  return CRITERION_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? kind;
}

export function nextUniqueId(prefix: string, existing: readonly string[]): string {
  const taken = new Set(existing);
  let index = existing.length + 1;
  while (taken.has(`${prefix}-${index}`)) {
    index += 1;
  }
  return `${prefix}-${index}`;
}

export function newEditableCriterion(
  kind: EditableCriterionKind,
  existingIds: readonly string[] = [],
): EditableCriterion {
  return {
    key: crypto.randomUUID(),
    id: nextUniqueId('criterion', existingIds),
    kind,
    weight: '',
    required: true,
    afterTurn: '',
    value: '',
    caseSensitive: false,
    trim: true,
    path: '',
    sha256: '',
    jsonSchema: kind === 'final_json' ? '{\n  "type": "object"\n}' : '',
    argv: kind === 'command' ? ['bun', 'test'] : [],
    timeoutMs: kind === 'command' ? '60000' : '',
    cwd: '',
    maxSteps: '',
    maxToolErrors: '',
    maxWallTimeMs: '',
    maxInputTokens: '',
    maxOutputTokens: '',
    maxCostUsd: '',
    rubric: '',
    minScore: '',
    memoryKey: '',
    memoryTextContains: '',
    memoryScope: '',
    memoryAtLeast: '',
    memoryOp: 'gte',
    memoryCountValue: kind === 'memory_count' ? '1' : '',
  };
}

export function withCriterionKind(
  criterion: EditableCriterion,
  kind: EditableCriterionKind,
  existingIds: readonly string[],
): EditableCriterion {
  const next = newEditableCriterion(kind, existingIds);
  return {
    ...next,
    key: criterion.key,
    id: criterion.id,
    weight: criterion.weight,
    required: criterion.required,
    afterTurn:
      criterion.kind.startsWith('memory_') && kind.startsWith('memory_') ? criterion.afterTurn : '',
  };
}

export function newFixtureFile(): EditableFixtureFile {
  return { key: crypto.randomUUID(), path: '', content: '', executable: false };
}

export function newEditableTurn(text = ''): EditableTurn {
  return { key: crypto.randomUUID(), role: 'user', text };
}

export function duplicateEditableCriterion(
  criterion: EditableCriterion,
  existingIds: readonly string[],
): EditableCriterion {
  return {
    ...criterion,
    key: crypto.randomUUID(),
    id: nextUniqueId(`${criterion.id.slice(0, 48)}_copy`, existingIds),
    argv: [...criterion.argv],
  };
}

export function duplicateEditableCase(
  caseDraft: EditableCase,
  existingIds: readonly string[],
): EditableCase {
  let criterionIds: string[] = [];
  const criteria = caseDraft.criteria.map((criterion) => {
    const copy = duplicateEditableCriterion(criterion, criterionIds);
    criterionIds = [...criterionIds, copy.id];
    return copy;
  });
  return {
    ...caseDraft,
    key: crypto.randomUUID(),
    id: nextUniqueId(`${caseDraft.id.slice(0, 52)}_copy`, existingIds),
    turns: caseDraft.turns.map((turn) => ({ ...turn, key: crypto.randomUUID() })),
    fixtureFiles: caseDraft.fixtureFiles.map((file) => ({ ...file, key: crypto.randomUUID() })),
    limits: { ...caseDraft.limits },
    criteria,
  };
}

export function newEditableCase(index: number, existingIds: readonly string[] = []): EditableCase {
  const id = existingIds.includes(`case-${index}`)
    ? nextUniqueId('case', existingIds)
    : `case-${index}`;
  return {
    key: crypto.randomUUID(),
    id,
    title: '',
    promptMode: 'single',
    prompt: '',
    turns: [],
    memory: '',
    workspaceKind: 'none',
    fixtureFiles: [],
    workspaceRefJson: '{\n  "kind": "folder",\n  "path": ""\n}',
    limits: { maxWallTimeMs: '', maxSteps: '', maxCostUsd: '' },
    criteria: [],
    tags: '',
  };
}

export function emptySuiteDraft(): EditableSuiteDraft {
  return {
    name: '',
    description: '',
    tags: '',
    defaultRepeats: '1',
    memory: '',
    scoring: {
      passRule: 'all_required',
      passThreshold: '',
      precedence: ['human', 'checker', 'judge'],
      judgeProviderId: '',
      judgeModelId: '',
    },
    requirements: { tools: '', skills: '', runnerIds: '', workspace: false },
    cases: [newEditableCase(1)],
  };
}

function optionalText(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

function memoryIsolationDraft(value: string | undefined): EditableMemoryIsolation {
  return value === 'shared' || value === 'ephemeral' ? value : '';
}

function applyLimitsDraft(
  editable: EditableCriterion,
  criterion: Extract<EvalCriterion, { kind: 'limits' }>,
): void {
  editable.maxSteps = optionalText(criterion.maxSteps);
  editable.maxToolErrors = optionalText(criterion.maxToolErrors);
  editable.maxWallTimeMs = optionalText(criterion.maxWallTimeMs);
  editable.maxInputTokens = optionalText(criterion.maxInputTokens);
  editable.maxOutputTokens = optionalText(criterion.maxOutputTokens);
  editable.maxCostUsd = optionalText(criterion.maxCostUsd);
}

function applyCriterionDetails(editable: EditableCriterion, criterion: EvalCriterion): void {
  switch (criterion.kind) {
    case 'text_contains':
    case 'text_not_contains':
      editable.value = criterion.value;
      editable.caseSensitive = criterion.caseSensitive ?? false;
      return;
    case 'text_equals':
      editable.value = criterion.value;
      editable.trim = criterion.trim ?? false;
      return;
    case 'final_json':
      editable.jsonSchema = JSON.stringify(criterion.schema, null, 2);
      return;
    case 'file_exists':
      editable.path = criterion.path;
      return;
    case 'file_changed':
      editable.path = criterion.path ?? '';
      return;
    case 'file_contains':
      editable.path = criterion.path;
      editable.value = criterion.value;
      return;
    case 'file_sha256':
      editable.path = criterion.path;
      editable.sha256 = criterion.sha256;
      return;
    case 'command':
      editable.argv = [...criterion.argv];
      editable.timeoutMs = String(criterion.timeoutMs);
      editable.cwd = criterion.cwd ?? '';
      return;
    case 'limits':
      applyLimitsDraft(editable, criterion);
      return;
    case 'judge':
      editable.rubric = criterion.rubric;
      editable.minScore = optionalText(criterion.minScore);
      return;
    case 'memory_has':
      editable.memoryKey = criterion.key ?? '';
      editable.memoryTextContains = criterion.textContains ?? '';
      editable.memoryScope = criterion.scope ?? '';
      editable.memoryAtLeast = optionalText(criterion.atLeast);
      return;
    case 'memory_absent':
      editable.memoryKey = criterion.key ?? '';
      editable.memoryTextContains = criterion.textContains ?? '';
      editable.memoryScope = criterion.scope ?? '';
      return;
    case 'memory_count':
      editable.memoryKey = criterion.key ?? '';
      editable.memoryScope = criterion.scope ?? '';
      editable.memoryOp = criterion.op;
      editable.memoryCountValue = String(criterion.value);
      return;
    default:
      return;
  }
}

function criterionToEditable(
  criterion: EvalCriterion,
  existingIds: readonly string[],
): EditableCriterion {
  const draft = newEditableCriterion(criterion.kind, existingIds);
  const editable: EditableCriterion = {
    ...draft,
    id: criterion.id,
    weight: optionalText(criterion.weight),
    required: criterion.required ?? true,
    afterTurn: optionalText(criterion.afterTurn),
  };
  applyCriterionDetails(editable, criterion);
  return editable;
}

export function draftFromDefinition(definition: EvalSuiteDefinition): EditableSuiteDraft {
  const cases = definition.cases.map((item) => {
    const existingIds: string[] = [];
    const criteria = item.criteria.map((criterion) => {
      const editable = criterionToEditable(criterion, existingIds);
      existingIds.push(editable.id);
      return editable;
    });
    const workspace =
      item.workspace.kind === 'fixture'
        ? item.workspace.files.map((file) => ({
            key: crypto.randomUUID(),
            path: file.path,
            content: file.content,
            executable: file.executable ?? false,
          }))
        : [];
    return {
      key: crypto.randomUUID(),
      id: item.id,
      title: item.title,
      promptMode: item.turns !== undefined ? ('turns' as const) : ('single' as const),
      prompt: item.turns !== undefined ? '' : (item.prompt ?? ''),
      turns:
        item.turns !== undefined
          ? item.turns.map((turn) => ({
              key: crypto.randomUUID(),
              role: turn.role,
              text: turn.text,
            }))
          : [],
      memory: memoryIsolationDraft(item.memory),
      workspaceKind: item.workspace.kind,
      fixtureFiles: workspace,
      workspaceRefJson:
        item.workspace.kind === 'workspaceRef'
          ? JSON.stringify(item.workspace.ref, null, 2)
          : '{\n  "kind": "folder",\n  "path": ""\n}',
      limits: {
        maxWallTimeMs:
          item.limits?.maxWallTimeMs === undefined ? '' : String(item.limits.maxWallTimeMs),
        maxSteps: item.limits?.maxSteps === undefined ? '' : String(item.limits.maxSteps),
        maxCostUsd: item.limits?.maxCostUsd === undefined ? '' : String(item.limits.maxCostUsd),
      },
      criteria,
      tags: item.tags.join(', '),
    };
  });
  return {
    name: definition.name,
    description: definition.description,
    tags: definition.tags.join(', '),
    defaultRepeats: String(definition.defaultRepeats),
    memory: memoryIsolationDraft(definition.memory),
    scoring: {
      passRule: definition.scoring.passRule,
      passThreshold:
        definition.scoring.passThreshold === undefined
          ? ''
          : String(definition.scoring.passThreshold),
      precedence: [...definition.scoring.precedence],
      judgeProviderId: definition.scoring.judgeModelRef?.providerId ?? '',
      judgeModelId: definition.scoring.judgeModelRef?.modelId ?? '',
    },
    requirements: {
      tools: (definition.requirements.tools ?? []).join(', '),
      skills: (definition.requirements.skills ?? []).join(', '),
      runnerIds: (definition.requirements.runnerIds ?? []).join(', '),
      workspace: definition.requirements.workspace ?? false,
    },
    cases: cases.length > 0 ? cases : [newEditableCase(1)],
  };
}
