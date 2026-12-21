import { describe, expect, test } from 'bun:test';
import type { WorkflowDefinition, WorkflowTemplate, WorkflowVersion } from '@harnesys/contracts';
import {
  workflowQueryKey,
  workflowsQueryKey,
  workflowTemplatesQueryKey,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';
import {
  applyWorkflowDefinitionMutation,
  applyWorkflowDeletedMutation,
  applyWorkflowsWatchFrame,
  applyWorkflowTemplateMutation,
} from './workflow-watch';
import {
  definition,
  frame,
  guardedClient,
  ORG_ID,
  spec,
  template,
  VERSION_ID,
  version,
  WORKFLOW_ID,
} from './workflow-watch-test-fixtures';

describe('workflow watch cache updates', () => {
  test('definition frame upserts list, detail and versions directly', () => {
    const { queryClient, counters } = guardedClient();
    const initial = definition();
    const updated = definition({ name: 'Audit v2', updatedAt: '2026-01-01T00:00:02.000Z' });
    const draft = version('ver-2', {
      versionNumber: 2,
      spec: { ...spec, meta: { name: 'v2', tags: [] } },
    });
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), [initial]);
    queryClient.setQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID), initial);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), [version()]);

    applyWorkflowsWatchFrame(queryClient, ORG_ID, frame({ definition: updated, version: draft }));

    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([
      updated,
    ]);
    expect(
      queryClient.getQueryData<WorkflowDefinition>(workflowQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toEqual(updated);
    expect(
      queryClient
        .getQueryData<WorkflowVersion[]>(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID))
        ?.map((entry) => entry.id),
    ).toEqual(['ver-2', 'ver-1']);
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('publish frame upserts the published version and archived/deleted frames remove entries', () => {
    const { queryClient, counters } = guardedClient();
    const initial = definition({ status: 'active', activeVersionId: VERSION_ID });
    const published = version(VERSION_ID, {
      status: 'published',
      publishedAt: '2026-01-01T00:00:02.000Z',
    });
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), [initial]);
    queryClient.setQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID), initial);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), [
      version(VERSION_ID, { status: 'draft' }),
    ]);

    applyWorkflowsWatchFrame(
      queryClient,
      ORG_ID,
      frame({ action: 'published', version: published }),
    );
    expect(
      queryClient.getQueryData<WorkflowVersion[]>(
        workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID),
      )?.[0]?.status,
    ).toBe('published');

    const archived = definition({ status: 'archived' });
    applyWorkflowsWatchFrame(
      queryClient,
      ORG_ID,
      frame({ action: 'archived', definition: archived }),
    );
    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([]);
    expect(
      queryClient.getQueryData<WorkflowDefinition>(workflowQueryKey(ORG_ID, WORKFLOW_ID))?.status,
    ).toBe('archived');

    applyWorkflowsWatchFrame(
      queryClient,
      ORG_ID,
      frame({ action: 'deleted', definition: undefined }),
    );
    expect(queryClient.getQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(queryClient.getQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('template frames upsert and remove template list entries directly', () => {
    const { queryClient, counters } = guardedClient();
    const key = [...workflowTemplatesQueryKey(ORG_ID), 'list'] as const;
    queryClient.setQueryData(key, []);
    const created = template();
    applyWorkflowsWatchFrame(queryClient, ORG_ID, {
      orgId: ORG_ID,
      kind: 'template',
      action: 'template_created',
      templateId: created.id,
      template: created,
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    expect(queryClient.getQueryData<WorkflowTemplate[]>(key)).toEqual([created]);

    applyWorkflowsWatchFrame(queryClient, ORG_ID, {
      orgId: ORG_ID,
      kind: 'template',
      action: 'template_deleted',
      templateId: created.id,
      updatedAt: '2026-01-01T00:00:02.000Z',
    });
    expect(queryClient.getQueryData<WorkflowTemplate[]>(key)).toEqual([]);
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('delete mutation helper removes definition caches directly without refetching', () => {
    const { queryClient, counters } = guardedClient();
    const current = definition();
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), [current]);
    queryClient.setQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID), current);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), [version()]);

    applyWorkflowDeletedMutation(queryClient, ORG_ID, WORKFLOW_ID, '2026-01-01T00:00:03.000Z');

    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([]);
    expect(queryClient.getQueryData(workflowQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(queryClient.getQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID))).toBeUndefined();
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('dialog-style mutation helpers insert mutation responses into caches directly', () => {
    const { queryClient, counters } = guardedClient();
    queryClient.setQueryData(workflowsQueryKey(ORG_ID), []);
    queryClient.setQueryData(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID), []);
    const draft = version();
    const created = definition({ draftVersionId: VERSION_ID, draft });
    applyWorkflowDefinitionMutation(queryClient, ORG_ID, created, { action: 'created' });
    expect(queryClient.getQueryData<WorkflowDefinition[]>(workflowsQueryKey(ORG_ID))).toEqual([
      created,
    ]);
    expect(
      queryClient.getQueryData<WorkflowDefinition>(workflowQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toEqual(created);
    expect(
      queryClient.getQueryData<WorkflowVersion[]>(workflowVersionsQueryKey(ORG_ID, WORKFLOW_ID)),
    ).toEqual([draft]);

    const templateKey = [...workflowTemplatesQueryKey(ORG_ID), 'list'] as const;
    queryClient.setQueryData(templateKey, []);
    const createdTemplate = template();
    applyWorkflowTemplateMutation(queryClient, ORG_ID, createdTemplate);
    expect(queryClient.getQueryData<WorkflowTemplate[]>(templateKey)).toEqual([createdTemplate]);
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });
});
