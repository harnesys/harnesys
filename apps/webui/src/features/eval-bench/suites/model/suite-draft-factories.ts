import type { EvalCriterion, EvalSuiteDefinition } from '@harnesys/contracts';
import type {
  EditableCase,
  EditableCriterion,
  EditableCriterionKind,
  EditableFixtureFile,
  EditableSuiteDraft,
} from './suite-draft-types';

export const CRITERION_KIND_OPTIONS: Array<{ value: EditableCriterionKind; label: string }> = [
  { value: 'text_non_empty', label: 'Text non-empty' },
  { value: 'text_contains', label: 'Text contains' },
  { value: 'text_not_contains', label: 'Text does not contain' },
  { value: 'text_equals', label: 'Text equals' },
  { value: 'final_json', label: 'Final JSON schema' },
  { value: 'file_exists', label: 'File exists' },
  { value: 'file_contains', label: 'File contains' },
  { value: 'file_sha256', label: 'File SHA-256' },
  { value: 'file_changed', label: 'File changed' },
  { value: 'command', label: 'Command (argv, exit 0)' },
  { value: 'limits', label: 'Limits' },
  { value: 'judge', label: 'Judge rubric' },
];

export function criterionKindLabel(kind: EditableCriterionKind): string {
  return CRITERION_KIND_OPTIONS.find((option) => option.value === kind)?.label ?? kind;
}

function nextId(prefix: string, existing: readonly string[]): string {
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
    id: nextId('criterion', existingIds),
    kind,
    weight: '',
    required: true,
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
  };
}

export function newFixtureFile(): EditableFixtureFile {
  return { key: crypto.randomUUID(), path: '', content: '', executable: false };
}

export function newEditableCase(index: number, existingIds: readonly string[] = []): EditableCase {
  const id = existingIds.includes(`case-${index}`) ? nextId('case', existingIds) : `case-${index}`;
  return {
    key: crypto.randomUUID(),
    id,
    title: '',
    prompt: '',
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
      prompt: item.prompt,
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
