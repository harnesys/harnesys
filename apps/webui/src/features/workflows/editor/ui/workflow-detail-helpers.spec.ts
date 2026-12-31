import { describe, expect, test } from 'bun:test';
import type { WorkflowDefinition, WorkflowSpec } from '@harnesys/contracts';
import { defaultWorkflowSpec } from '../model/workflow-catalog';
import {
  nextWorkflowPublishVersion,
  reconcileEditorSpecAfterMutation,
  workflowSaveActionOf,
} from './workflow-detail-helpers';

function state(draftHash: string | null, activeHash: string | null) {
  return {
    draft: draftHash === null ? null : { contentHash: draftHash },
    activeVersion: activeHash === null ? null : { contentHash: activeHash },
  };
}

function definition(spec: WorkflowSpec): WorkflowDefinition {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orgId: 'org-1',
    slug: 'audit',
    name: 'Audit',
    description: '',
    tags: [],
    status: 'active',
    activeVersionId: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    activeVersion: {
      id: '22222222-2222-4222-8222-222222222222',
      definitionId: '11111111-1111-4111-8111-111111111111',
      versionNumber: 2,
      status: 'published',
      spec,
      inputSchema: {},
      outputSchema: {},
      capabilities: {
        agents: [],
        tools: [],
        usesScripts: false,
        usesIssueOps: false,
        usesNotify: false,
        usesHuman: false,
        usesWorktrees: false,
        usesSubflows: false,
        subflowWorkflowIds: [],
      },
      contentHash: 'active-hash',
      publishedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  };
}

describe('workflowSaveActionOf', () => {
  test('shows save while the graph has unsaved edits', () => {
    expect(workflowSaveActionOf(true, state('draft', 'active'), undefined)).toBe('save');
  });

  test('shows publish for an unpublished saved draft', () => {
    expect(workflowSaveActionOf(false, state('draft', null), undefined)).toBe('publish');
    expect(workflowSaveActionOf(false, state('draft', 'active'), undefined)).toBe('publish');
  });

  test('shows a disabled save when the saved content is already published', () => {
    expect(workflowSaveActionOf(false, state('same', 'same'), undefined)).toBe('saved');
    expect(workflowSaveActionOf(false, state(null, 'active'), undefined)).toBe('saved');
  });

  test('uses separately loaded draft versions', () => {
    expect(workflowSaveActionOf(false, state(null, null), { contentHash: 'draft' })).toBe(
      'publish',
    );
  });
});

describe('nextWorkflowPublishVersion', () => {
  const published2 = { versionNumber: 2, status: 'published' as const };
  const published1 = { versionNumber: 1, status: 'published' as const };

  test('uses the existing draft version number when publishing a draft', () => {
    expect(
      nextWorkflowPublishVersion(
        {
          draft: { versionNumber: 3 },
          activeVersion: { versionNumber: 2 },
          latestVersionNumber: 3,
        },
        [{ versionNumber: 3, status: 'draft' }, published2, published1],
      ),
    ).toBe(3);
  });

  test('finds a draft version in the version list even if the definition omits draft', () => {
    expect(
      nextWorkflowPublishVersion({ latestVersionNumber: 4 }, [
        { versionNumber: 4, status: 'draft' },
        published2,
        published1,
      ]),
    ).toBe(4);
  });

  test('uses the highest known version plus one when there is no draft', () => {
    expect(nextWorkflowPublishVersion({ latestVersionNumber: 2 }, [published2, published1])).toBe(
      3,
    );
    expect(nextWorkflowPublishVersion({ activeVersion: { versionNumber: 2 } }, [published1])).toBe(
      3,
    );
    expect(nextWorkflowPublishVersion({}, [published2, published1])).toBe(3);
    expect(nextWorkflowPublishVersion({}, [])).toBe(1);
  });
});

describe('reconcileEditorSpecAfterMutation', () => {
  const base = defaultWorkflowSpec('Audit');

  test('marks the editor clean when the saved spec is still current', () => {
    const next = definition(base);
    expect(
      reconcileEditorSpecAfterMutation(
        { spec: base, key: 'old', dirty: true },
        base,
        next,
        undefined,
      ),
    ).toEqual({
      spec: base,
      key: `11111111-1111-4111-8111-111111111111:active-hash`,
      dirty: false,
    });
  });

  test('keeps newer edits dirty when the user edited while saving', () => {
    const edited = defaultWorkflowSpec('Audit edited');
    const next = definition(base);
    const result = reconcileEditorSpecAfterMutation(
      { spec: edited, key: 'old', dirty: true },
      base,
      next,
      undefined,
    );
    expect(result?.dirty).toBe(true);
    expect(result?.spec).toBe(edited);
  });

  test('leaves an uninitialized editor untouched', () => {
    expect(reconcileEditorSpecAfterMutation(null, base, definition(base), undefined)).toBeNull();
  });
});
