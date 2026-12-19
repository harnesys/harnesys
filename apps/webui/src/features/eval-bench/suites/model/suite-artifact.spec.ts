import { describe, expect, test } from 'bun:test';
import type { EvalSuiteArtifact } from '@harnesys/contracts';
import { validateSuiteArtifactJson } from './suite-artifact';
import { buildSuiteDefinition } from './suite-draft';
import { emptySuiteDraft, newEditableCriterion } from './suite-draft-factories';
import type { EditableSuiteDraft } from './suite-draft-types';

function validArtifact(): EvalSuiteArtifact {
  const base = emptySuiteDraft();
  const caseDraft = base.cases[0];
  if (!caseDraft) {
    throw new Error('expected case');
  }
  const draft: EditableSuiteDraft = {
    ...base,
    name: 'Imported suite',
    cases: [
      {
        ...caseDraft,
        id: 'case-1',
        title: 'Reply',
        prompt: 'Hello',
        criteria: [{ ...newEditableCriterion('text_non_empty'), id: 'check-1' }],
      },
    ],
  };
  const built = buildSuiteDefinition(draft);
  if (!built.definition) {
    throw new Error('expected valid draft');
  }
  return {
    schemaVersion: 1,
    kind: 'harnesys.eval-suite',
    source: { kind: 'custom', exportedAt: new Date().toISOString() },
    definition: built.definition,
  };
}

describe('validateSuiteArtifactJson', () => {
  test('accepts a valid artifact', () => {
    const result = validateSuiteArtifactJson(JSON.stringify(validArtifact()));
    expect(result.errors).toEqual([]);
    expect(result.artifact?.definition.name).toBe('Imported suite');
  });

  test('rejects command criteria', () => {
    const artifact = validArtifact();
    const caseDraft = artifact.definition.cases[0];
    if (!caseDraft) {
      throw new Error('expected case');
    }
    caseDraft.criteria.push({
      id: 'cmd',
      kind: 'command',
      argv: ['bun', 'test'],
      timeoutMs: 60000,
    });
    const result = validateSuiteArtifactJson(JSON.stringify(artifact));
    expect(result.artifact).toBeNull();
    expect(result.errors.some((message) => message.includes('Command criteria'))).toBe(true);
  });

  test('rejects non-folder workspace refs', () => {
    const artifact = validArtifact();
    const caseDraft = artifact.definition.cases[0];
    if (!caseDraft) {
      throw new Error('expected case');
    }
    caseDraft.workspace = { kind: 'workspaceRef', ref: { kind: 'source', sourceId: 'src-1' } };
    const result = validateSuiteArtifactJson(JSON.stringify(artifact));
    expect(result.artifact).toBeNull();
    expect(
      result.errors.some((message) => message.includes('only folder workspace references')),
    ).toBe(true);
  });

  test('rejects forbidden record keys', () => {
    const raw = JSON.stringify(validArtifact()).replace(
      '"description":""',
      '"description":"","__proto__":{}',
    );
    const result = validateSuiteArtifactJson(raw);
    expect(result.artifact).toBeNull();
    expect(result.errors.some((message) => message.includes('Forbidden key'))).toBe(true);
  });

  test('rejects invalid JSON', () => {
    const result = validateSuiteArtifactJson('{');
    expect(result.artifact).toBeNull();
    expect(result.errors).toEqual(['Suite JSON is not valid JSON']);
  });
});
