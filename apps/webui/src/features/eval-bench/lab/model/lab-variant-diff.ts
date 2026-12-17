import type { EvalVariantView } from '@harnesys/contracts';
import { readPatchModel } from '../../model/eval-model';
import { effortDraftText, generationDraftText, modelDraftText } from './lab-model-diff';
import { parseListField, type VariantPatchDraft } from './lab-patch';

export type VariantDiffField =
  | 'instructions'
  | 'model'
  | 'effort'
  | 'generation'
  | 'role'
  | 'skills'
  | 'tools'
  | 'defaultModeId'
  | 'executionProfileId'
  | 'budgetUsdDaily'
  | 'packsJson'
  | 'configPatchJson';

export type VariantDraftChangeKind = 'instructions' | 'text' | 'list' | 'json';

export interface VariantDraftChange {
  field: VariantDiffField;
  label: string;
  before: string;
  after: string;
  kind: VariantDraftChangeKind;
}

interface DiffFieldSpec {
  field: VariantDiffField;
  label: string;
  kind: VariantDraftChangeKind;
  read: (draft: VariantPatchDraft) => string;
  normalize: (value: string) => string;
}

function normalizeText(value: string): string {
  return value.trim();
}

function normalizeList(value: string): string {
  return parseListField(value).join(', ');
}

function normalizeJson(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '{}';
  }
  try {
    return JSON.stringify(JSON.parse(trimmed));
  } catch {
    return trimmed;
  }
}

function fieldRead(key: keyof VariantPatchDraft): (draft: VariantPatchDraft) => string {
  return (draft) => draft[key];
}

const DIFF_FIELDS: readonly DiffFieldSpec[] = [
  {
    field: 'instructions',
    label: 'Instructions',
    kind: 'instructions',
    read: fieldRead('instructions'),
    normalize: (value) => value,
  },
  {
    field: 'model',
    label: 'Model',
    kind: 'text',
    read: modelDraftText,
    normalize: normalizeText,
  },
  {
    field: 'effort',
    label: 'Effort',
    kind: 'text',
    read: effortDraftText,
    normalize: normalizeText,
  },
  {
    field: 'generation',
    label: 'Generation',
    kind: 'text',
    read: generationDraftText,
    normalize: normalizeText,
  },
  { field: 'role', label: 'Role', kind: 'text', read: fieldRead('role'), normalize: normalizeText },
  {
    field: 'skills',
    label: 'Skills',
    kind: 'list',
    read: fieldRead('skills'),
    normalize: normalizeList,
  },
  {
    field: 'tools',
    label: 'Tools',
    kind: 'list',
    read: fieldRead('tools'),
    normalize: normalizeList,
  },
  {
    field: 'defaultModeId',
    label: 'Default mode',
    kind: 'text',
    read: fieldRead('defaultModeId'),
    normalize: normalizeText,
  },
  {
    field: 'executionProfileId',
    label: 'Execution profile',
    kind: 'text',
    read: fieldRead('executionProfileId'),
    normalize: normalizeText,
  },
  {
    field: 'budgetUsdDaily',
    label: 'Daily budget (limit)',
    kind: 'text',
    read: fieldRead('budgetUsdDaily'),
    normalize: normalizeText,
  },
  {
    field: 'packsJson',
    label: 'Packs',
    kind: 'json',
    read: fieldRead('packsJson'),
    normalize: normalizeJson,
  },
  {
    field: 'configPatchJson',
    label: 'Config patch (model & limits)',
    kind: 'json',
    read: fieldRead('configPatchJson'),
    normalize: normalizeJson,
  },
];

export function diffVariantDrafts(
  before: VariantPatchDraft,
  after: VariantPatchDraft,
): VariantDraftChange[] {
  const changes: VariantDraftChange[] = [];
  for (const spec of DIFF_FIELDS) {
    const left = spec.read(before);
    const right = spec.read(after);
    if (spec.normalize(left) === spec.normalize(right)) {
      continue;
    }
    changes.push({
      field: spec.field,
      label: spec.label,
      before: left,
      after: right,
      kind: spec.kind,
    });
  }
  return changes;
}

export function changedFieldLabels(before: VariantPatchDraft, after: VariantPatchDraft): string[] {
  return diffVariantDrafts(before, after).map((change) => change.label);
}

const PATCH_LABELS: Record<string, string> = {
  instructions: 'Instructions',
  role: 'Role',
  skills: 'Skills',
  tools: 'Tools',
  packs: 'Packs',
  defaultModeId: 'Default mode',
  budgetUsdDaily: 'Budget',
  executionProfileId: 'Execution profile',
  defaultWorkspaceRef: 'Workspace',
  configPatch: 'Config patch',
  model: 'Model',
};

export function variantPatchLabels(variant: EvalVariantView): string[] {
  const patch = variant.patch;
  if (!patch) {
    return [];
  }
  const labels: string[] = [];
  for (const key of Object.keys(patch)) {
    if (key === 'model') {
      labels.push('Model');
      const model = readPatchModel(patch);
      if (model?.effort !== undefined) {
        labels.push('Effort');
      }
      if (model?.generation !== undefined) {
        labels.push('Generation');
      }
      continue;
    }
    const label = PATCH_LABELS[key];
    if (label) {
      labels.push(label);
    }
  }
  return labels;
}

export function variantSourceDetail(variant: EvalVariantView): string {
  if (variant.sourceKind === 'agent' && variant.sourceAgentId) {
    return `agent ${variant.sourceAgentId.slice(0, 8)}`;
  }
  if (variant.sourceKind === 'variant' && variant.baseVariantId) {
    return `variant ${variant.baseVariantId.slice(0, 8)}`;
  }
  return 'base snapshot';
}
