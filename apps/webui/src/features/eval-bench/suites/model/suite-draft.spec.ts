import { describe, expect, test } from 'bun:test';
import { buildSuiteDefinition } from './suite-draft';
import {
  duplicateEditableCase,
  duplicateEditableCriterion,
  emptySuiteDraft,
  newEditableCriterion,
} from './suite-draft-factories';
import type { EditableSuiteDraft } from './suite-draft-types';

function validDraft(): EditableSuiteDraft {
  const base = emptySuiteDraft();
  const criterion = { ...newEditableCriterion('text_non_empty'), id: 'check-1' };
  const caseDraft = base.cases[0];
  if (!caseDraft) {
    throw new Error('expected default case');
  }
  return {
    ...base,
    name: 'Smoke suite',
    cases: [
      {
        ...caseDraft,
        id: 'case-1',
        title: 'Basic reply',
        prompt: 'Say hello',
        criteria: [criterion],
      },
    ],
  };
}

describe('buildSuiteDefinition', () => {
  test('builds a valid suite from a filled draft', () => {
    const result = buildSuiteDefinition(validDraft());
    expect(result.errors).toEqual([]);
    expect(result.definition?.name).toBe('Smoke suite');
    expect(result.definition?.cases[0]?.criteria).toHaveLength(1);
  });

  test('reports duplicate case and criterion ids', () => {
    const draft = validDraft();
    const caseDraft = draft.cases[0];
    if (!caseDraft) {
      throw new Error('expected case');
    }
    const criterion = caseDraft.criteria[0];
    if (!criterion) {
      throw new Error('expected criterion');
    }
    const duplicate = duplicateEditableCase(caseDraft, [caseDraft.id]);
    duplicate.id = caseDraft.id;
    const draftWithDuplicateCase: EditableSuiteDraft = {
      ...draft,
      cases: [
        { ...caseDraft, criteria: [criterion, { ...criterion, key: crypto.randomUUID() }] },
        duplicate,
      ],
    };
    const result = buildSuiteDefinition(draftWithDuplicateCase);
    expect(result.errors.some((message) => message.includes('already used by another case'))).toBe(
      true,
    );
    expect(result.errors.some((message) => message.includes('already used in this case'))).toBe(
      true,
    );
  });

  test('rejects non-folder workspace references', () => {
    const draft = validDraft();
    const caseDraft = draft.cases[0];
    if (!caseDraft) {
      throw new Error('expected case');
    }
    const result = buildSuiteDefinition({
      ...draft,
      cases: [
        {
          ...caseDraft,
          workspaceKind: 'workspaceRef',
          workspaceRefJson: JSON.stringify({ kind: 'source', sourceId: 'src-1' }),
        },
      ],
    });
    expect(result.definition).toBeNull();
    expect(
      result.errors.some((message) => message.includes('only folder workspace references')),
    ).toBe(true);
  });

  test('rejects duplicate and reserved fixture paths', () => {
    const draft = validDraft();
    const caseDraft = draft.cases[0];
    if (!caseDraft) {
      throw new Error('expected case');
    }
    const result = buildSuiteDefinition({
      ...draft,
      cases: [
        {
          ...caseDraft,
          workspaceKind: 'fixture',
          fixtureFiles: [
            { key: 'a', path: 'src/index.ts', content: 'a', executable: false },
            { key: 'b', path: 'src/index.ts', content: 'b', executable: false },
            { key: 'c', path: '.harnesys-eval-owner.json', content: '{}', executable: false },
          ],
        },
      ],
    });
    expect(result.errors.some((message) => message.includes('duplicates path'))).toBe(true);
    expect(result.errors.some((message) => message.includes('reserved path'))).toBe(true);
  });

  test('reports duplicate requirement ids', () => {
    const draft = validDraft();
    const result = buildSuiteDefinition({
      ...draft,
      requirements: { ...draft.requirements, runnerIds: 'opencode, opencode' },
    });
    expect(result.errors.some((message) => message.includes('duplicate "opencode"'))).toBe(true);
  });
});

describe('duplicate draft helpers', () => {
  test('creates unique case and criterion ids', () => {
    const draft = validDraft();
    const caseDraft = draft.cases[0];
    if (!caseDraft) {
      throw new Error('expected case');
    }
    const copy = duplicateEditableCase(caseDraft, [caseDraft.id]);
    expect(copy.key).not.toBe(caseDraft.key);
    expect(copy.id).not.toBe(caseDraft.id);
    expect(copy.criteria[0]?.id).not.toBe(caseDraft.criteria[0]?.id);
    const criterion = caseDraft.criteria[0];
    if (!criterion) {
      throw new Error('expected criterion');
    }
    const criterionCopy = duplicateEditableCriterion(criterion, [criterion.id]);
    expect(criterionCopy.id).not.toBe(criterion.id);
    expect(criterionCopy.key).not.toBe(criterion.key);
  });
});
