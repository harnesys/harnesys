import { describe, expect, test } from 'bun:test';
import {
  CreateWorkflowBodySchema,
  ListWorkflowsQuerySchema,
  PublishWorkflowBodySchema,
  ValidateWorkflowBodySchema,
  validateWorkflowSpec,
  WorkflowDefinitionSchema,
  WorkflowVersionSchema,
} from './workflows-definitions.ts';
import {
  ImportWorkflowBodySchema,
  WORKFLOW_EXPORT_FORMAT,
  WORKFLOW_EXPORT_VERSION,
  WorkflowExportDocumentSchema,
} from './workflows-export.ts';
import {
  WorkflowPreflightBodySchema,
  WorkflowPreflightResponseSchema,
} from './workflows-preflight.ts';
import {
  CreateWorkflowTemplateBodySchema,
  ListWorkflowTemplatesResponseSchema,
} from './workflows-templates.ts';

const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const ORG_ID = '44444444-4444-4444-8444-444444444444';

function graphOf(nodes: unknown[], edges: unknown[]) {
  return { nodes, edges };
}

function minimalGraph() {
  return graphOf(
    [
      { id: 'start', type: 'start' },
      { id: 'done', type: 'end' },
    ],
    [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
  );
}

function minimalSpec() {
  return { meta: { name: 'Audit' }, graph: minimalGraph() };
}

describe('definitions, preflight, templates and export', () => {
  test('create/update/publish/validate bodies accept valid specs', () => {
    expect(CreateWorkflowBodySchema.safeParse({ name: 'Audit', spec: minimalSpec() }).success).toBe(
      true,
    );
    expect(CreateWorkflowBodySchema.safeParse({ name: 'Audit' }).success).toBe(false);
    expect(PublishWorkflowBodySchema.safeParse({ changeNote: 'v1' }).success).toBe(true);
    expect(ValidateWorkflowBodySchema.safeParse({ spec: minimalSpec() }).success).toBe(true);
    expect(
      ValidateWorkflowBodySchema.safeParse({ spec: minimalSpec(), workflowId: WORKFLOW_ID })
        .success,
    ).toBe(true);
    expect(
      ValidateWorkflowBodySchema.safeParse({ spec: minimalSpec(), workflowId: 'not-a-uuid' })
        .success,
    ).toBe(false);
    expect(validateWorkflowSpec(minimalSpec())).toEqual({ valid: true, issues: [] });
    const invalid = validateWorkflowSpec({ meta: { name: 'x' }, graph: graphOf([], []) });
    expect(invalid.valid).toBe(false);
    expect(invalid.issues.length).toBeGreaterThan(0);
  });

  test('definitions and versions parse with defaults', () => {
    const definition = WorkflowDefinitionSchema.parse({
      id: WORKFLOW_ID,
      orgId: ORG_ID,
      slug: 'audit',
      name: 'Audit',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    expect(definition.tags).toEqual([]);
    expect(definition.activeVersionId).toBeNull();
    expect(definition.archivedAt).toBeNull();
    expect(
      WorkflowDefinitionSchema.parse({
        id: WORKFLOW_ID,
        orgId: ORG_ID,
        slug: 'audit',
        name: 'Audit',
        status: 'archived',
        archivedAt: '2026-01-02T00:00:00Z',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      }).archivedAt,
    ).toBe('2026-01-02T00:00:00Z');
    const version = WorkflowVersionSchema.parse({
      id: VERSION_ID,
      definitionId: WORKFLOW_ID,
      versionNumber: 1,
      status: 'published',
      spec: minimalSpec(),
      inputSchema: {},
      outputSchema: {},
      capabilities: {},
      contentHash: 'sha256:abc',
      publishedAt: '2026-01-01T00:00:00Z',
      createdAt: '2026-01-01T00:00:00Z',
    });
    expect(version.capabilities.usesScripts).toBe(false);
    expect(version.capabilities.agents).toEqual([]);
  });

  test('preflight request needs a spec or workflow reference', () => {
    expect(WorkflowPreflightBodySchema.safeParse({}).success).toBe(false);
    expect(WorkflowPreflightBodySchema.safeParse({ spec: minimalSpec() }).success).toBe(true);
    expect(WorkflowPreflightBodySchema.safeParse({ workflowId: WORKFLOW_ID }).success).toBe(true);
    expect(ListWorkflowsQuerySchema.parse({})).toEqual({});
    expect(ListWorkflowsQuerySchema.parse({ includeArchived: 'true' })).toEqual({
      includeArchived: 'true',
    });
    expect(
      ListWorkflowsQuerySchema.parse({ includeArchived: 'false', status: 'archived' }),
    ).toEqual({ includeArchived: 'false', status: 'archived' });
    expect(ListWorkflowsQuerySchema.safeParse({ includeArchived: '1' }).success).toBe(false);
    const preflight = WorkflowPreflightResponseSchema.parse({
      phases: [],
      steps: { kind: 'exact', value: 2 },
      agentCalls: { kind: 'range', min: 0, max: 10 },
      costUsd: { kind: 'unknown' },
    });
    expect(preflight.limits.maxAgentCalls).toBe(1000);
    expect(preflight.confirmationRequired).toBe(true);
  });

  test('templates and export/import documents parse', () => {
    expect(
      CreateWorkflowTemplateBodySchema.safeParse({ name: 'Audit template', spec: minimalSpec() })
        .success,
    ).toBe(true);
    expect(
      ListWorkflowTemplatesResponseSchema.parse({
        items: [{ id: 'bundled:audit', source: 'bundled', name: 'Audit', spec: minimalSpec() }],
      }).items.length,
    ).toBe(1);
    const definition = {
      id: WORKFLOW_ID,
      orgId: ORG_ID,
      slug: 'audit',
      name: 'Audit',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const version = {
      id: VERSION_ID,
      definitionId: WORKFLOW_ID,
      versionNumber: 1,
      status: 'published',
      spec: minimalSpec(),
      inputSchema: {},
      outputSchema: {},
      capabilities: {},
      contentHash: 'sha256:abc',
      publishedAt: '2026-01-01T00:00:00Z',
      createdAt: '2026-01-01T00:00:00Z',
    };
    const document = WorkflowExportDocumentSchema.parse({
      format: WORKFLOW_EXPORT_FORMAT,
      version: WORKFLOW_EXPORT_VERSION,
      exportedAt: '2026-01-01T00:00:00Z',
      definition,
      versions: [version],
    });
    expect(document.dependencies).toEqual([]);
    expect(ImportWorkflowBodySchema.safeParse({ document }).success).toBe(true);
  });
});
