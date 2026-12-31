import { describe, expect, test } from 'bun:test';
import type {
  WorkflowCapabilities,
  WorkflowDefinition,
  WorkflowSpec,
  WorkflowVersion,
} from '@harnesys/contracts';
import { resolveWorkflowSubflowSource, workflowInlineSourceKey } from '@/features/workflows/common';
import {
  buildWorkflowSubflowCatalog,
  collectWorkflowSubflowVersionRequests,
  SUBFLOW_ACTIVE_VERSION_VALUE,
  subflowVersionIdFromSelectValue,
  subflowVersionOptions,
  subflowVersionSelectValue,
} from './workflow-subflow-catalog';

const CAPS: WorkflowCapabilities = {
  agents: [],
  tools: [],
  usesScripts: false,
  usesIssueOps: false,
  usesNotify: false,
  usesHuman: false,
  usesWorktrees: false,
  usesSubflows: false,
  subflowWorkflowIds: [],
};

function spec(name: string): WorkflowSpec {
  return {
    schemaVersion: 1,
    meta: { name, tags: [] },
    inputs: {},
    outputs: {},
    phases: [],
    graph: {
      nodes: [{ id: 'start', type: 'start' }],
      edges: [],
    },
  };
}

function version(
  id: string,
  definitionId: string,
  status: 'draft' | 'published',
  versionNumber = status === 'published' ? 1 : 2,
): WorkflowVersion {
  return {
    id,
    definitionId,
    versionNumber,
    status,
    spec: spec(id),
    inputSchema: {},
    outputSchema: {},
    capabilities: CAPS,
    contentHash: id,
    publishedAt: status === 'published' ? '2026-01-01T00:00:00.000Z' : null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function definition(
  id: string,
  name: string,
  active: WorkflowVersion | null,
  draft: WorkflowVersion | null,
): WorkflowDefinition {
  return {
    id,
    orgId: 'org-1',
    slug: id,
    name,
    description: '',
    tags: [],
    status: active === null ? 'draft' : 'active',
    activeVersionId: active?.id ?? null,
    archivedAt: null,
    draftVersionId: draft?.id ?? null,
    activeVersion: active,
    draft,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('workflow subflow catalog', () => {
  test('maps active, draft, unpublished and extra versions', () => {
    const active = version('v-active', 'wf-a', 'published');
    const draft = version('v-draft', 'wf-a', 'draft');
    const extra = version('v-old', 'wf-a', 'published');
    const draftOnly = version('d-only', 'wf-d', 'draft');
    const catalog = buildWorkflowSubflowCatalog({
      definitions: [
        definition('wf-a', 'Alpha', active, draft),
        definition('wf-d', 'Draft only', null, draftOnly),
        definition('wf-u', 'Unpublished', null, null),
      ],
      versions: [extra],
    });
    expect(resolveWorkflowSubflowSource(catalog, 'wf-a')).toMatchObject({
      availability: 'available',
      versionId: 'v-active',
      name: 'Alpha',
    });
    expect(resolveWorkflowSubflowSource(catalog, 'wf-a', 'v-draft')).toMatchObject({
      availability: 'draft',
      versionId: 'v-draft',
    });
    expect(resolveWorkflowSubflowSource(catalog, 'wf-a', 'v-old')).toMatchObject({
      availability: 'available',
      versionId: 'v-old',
      spec: extra.spec,
    });
    expect(resolveWorkflowSubflowSource(catalog, 'wf-d')).toMatchObject({
      availability: 'draft',
      versionId: 'd-only',
    });
    expect(resolveWorkflowSubflowSource(catalog, 'wf-u')).toMatchObject({
      availability: 'unpublished',
      spec: null,
    });
    expect(resolveWorkflowSubflowSource(catalog, 'missing')).toBeUndefined();
    expect(workflowInlineSourceKey('wf-a', 'v-old')).toBe('wf-a:v-old');
  });

  test('requests only pinned non-active/draft versions once, including nested bodies', () => {
    const active = version('v-active', 'wf-a', 'published');
    const draft = version('v-draft', 'wf-a', 'draft');
    const definitions = [definition('wf-a', 'Alpha', active, draft)];
    const workflowSpec: WorkflowSpec = {
      ...spec('Parent'),
      graph: {
        nodes: [
          {
            id: 'each',
            type: 'foreach',
            items: 'inputs.items',
            maxItems: 10,
            errorMode: 'fail-fast',
            streaming: false,
            body: {
              nodes: [
                {
                  id: 'call-old',
                  type: 'subflow',
                  workflowId: 'wf-a',
                  versionId: 'v-old',
                  inputs: {},
                },
                {
                  id: 'call-active',
                  type: 'subflow',
                  workflowId: 'wf-a',
                  versionId: 'v-active',
                  inputs: {},
                },
                {
                  id: 'call-latest',
                  type: 'subflow',
                  workflowId: 'wf-a',
                  inputs: {},
                },
              ],
              edges: [],
            },
          },
          {
            id: 'call-duplicate',
            type: 'subflow',
            workflowId: 'wf-a',
            versionId: 'v-old',
            inputs: {},
          },
        ],
        edges: [],
      },
    };
    expect(collectWorkflowSubflowVersionRequests(workflowSpec, definitions)).toEqual([
      { workflowId: 'wf-a', versionId: 'v-old' },
    ]);
    expect(collectWorkflowSubflowVersionRequests(null, definitions)).toEqual([]);
  });

  test('builds published subflow version options with active and unavailable current values', () => {
    const versions = [
      version('v1', 'wf-a', 'published', 1),
      version('v2', 'wf-a', 'published', 2),
      version('v3', 'wf-a', 'draft', 3),
    ];
    expect(subflowVersionOptions(versions, undefined).map((option) => option.label)).toEqual([
      'Active published version',
      'v2',
      'v1',
    ]);
    expect(subflowVersionSelectValue(undefined)).toBe(SUBFLOW_ACTIVE_VERSION_VALUE);
    expect(subflowVersionIdFromSelectValue(SUBFLOW_ACTIVE_VERSION_VALUE)).toBeUndefined();
    expect(subflowVersionIdFromSelectValue('v1')).toBe('v1');
    expect(subflowVersionOptions(versions, 'v3').at(-1)).toEqual({
      value: 'v3',
      label: 'v3 — not published',
    });
    expect(subflowVersionOptions(versions, 'missing').at(-1)).toEqual({
      value: 'missing',
      label: 'Unknown version missing…',
    });
    expect(subflowVersionOptions([], 'pinned', { loading: true }).at(-1)).toEqual({
      value: 'pinned',
      label: 'Pinned version pinned…',
    });
  });
});
