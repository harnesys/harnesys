import { describe, expect, test } from 'bun:test';
import type { WorkflowDefinition, WorkflowRun } from '@harnesys/contracts';
import {
  filterWorkflowDefinitions,
  filterWorkflowRuns,
  pickActiveWorkflowRun,
  workflowDefinitionMatchesQuery,
  workflowDefinitionMeta,
  workflowRunLabel,
  workflowRunMeta,
  workflowRunOriginLabel,
  workflowTags,
  workflowVersionLabel,
} from './workflow-library';

function definition(overrides: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orgId: 'org-1',
    slug: 'audit',
    name: 'Audit',
    description: 'Audit files',
    tags: ['security', 'code'],
    status: 'active',
    activeVersionId: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function run(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: 'run-1',
    orgId: 'org-1',
    definitionId: '11111111-1111-4111-8111-111111111111',
    versionId: '22222222-2222-4222-8222-222222222222',
    origin: 'ui',
    status: 'running',
    outcome: null,
    initiator: null,
    archivedAt: null,
    inputs: {},
    usage: {
      usd: 0,
      tokens: 0,
      steps: 2,
      agentCalls: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:01.000Z',
    settledAt: null,
    ...overrides,
  };
}

describe('workflow library model', () => {
  test('filters definitions by query and tag and lists tags', () => {
    const items = [
      definition(),
      definition({
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Release',
        slug: 'release',
        description: 'Ship things',
        tags: ['release'],
      }),
    ];
    expect(workflowTags(items)).toEqual(['code', 'release', 'security']);
    expect(filterWorkflowDefinitions(items, '').map((item) => item.slug)).toEqual([
      'audit',
      'release',
    ]);
    expect(filterWorkflowDefinitions(items, 'ship').map((item) => item.slug)).toEqual(['release']);
    expect(filterWorkflowDefinitions(items, 'security').map((item) => item.slug)).toEqual([
      'audit',
    ]);
    expect(filterWorkflowDefinitions(items, '', 'release').map((item) => item.slug)).toEqual([
      'release',
    ]);
    expect(workflowDefinitionMatchesQuery(items[0] as WorkflowDefinition, 'audit')).toBe(true);
    expect(workflowDefinitionMatchesQuery(items[0] as WorkflowDefinition, 'nope')).toBe(false);
    const archived = definition({
      id: '55555555-5555-4555-8555-555555555555',
      status: 'archived',
      archivedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(filterWorkflowDefinitions([archived], '').length).toBe(0);
    expect(
      filterWorkflowDefinitions([archived], '', null, { includeArchived: true }).map(
        (item) => item.id,
      ),
    ).toEqual([archived.id]);
  });

  test('formats versions and metadata', () => {
    expect(workflowVersionLabel(definition())).toBe('unpublished');
    expect(workflowVersionLabel(definition({ latestVersionNumber: 1, activeVersion: null }))).toBe(
      'draft v1',
    );
    expect(workflowVersionLabel(definition({ latestVersionNumber: 2, activeVersion: null }))).toBe(
      'draft v2',
    );
    expect(
      workflowVersionLabel(
        definition({
          latestVersionNumber: 2,
          activeVersionId: 'v2-id',
          activeVersion: {
            id: 'v2-id',
            definitionId: '11111111-1111-4111-8111-111111111111',
            versionNumber: 2,
            status: 'published',
            spec: {
              schemaVersion: 1,
              meta: { name: 'Audit', tags: [] },
              inputs: {},
              outputs: {},
              phases: [],
              graph: { nodes: [], edges: [] },
            },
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
            contentHash: 'hash',
            publishedAt: '2026-01-01T00:00:00.000Z',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        }),
      ),
    ).toBe('v2');
    expect(
      workflowVersionLabel(
        definition({
          latestVersionNumber: 4,
          activeVersionId: 'v3-id',
          activeVersion: {
            id: 'v3-id',
            definitionId: '11111111-1111-4111-8111-111111111111',
            versionNumber: 3,
            status: 'published',
            spec: {
              schemaVersion: 1,
              meta: { name: 'Audit', tags: [] },
              inputs: {},
              outputs: {},
              phases: [],
              graph: { nodes: [], edges: [] },
            },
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
            contentHash: 'hash-3',
            publishedAt: '2026-01-01T00:00:00.000Z',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
          draft: {
            id: 'v4-id',
            definitionId: '11111111-1111-4111-8111-111111111111',
            versionNumber: 4,
            status: 'draft',
            spec: {
              schemaVersion: 1,
              meta: { name: 'Audit', tags: [] },
              inputs: {},
              outputs: {},
              phases: [],
              graph: { nodes: [], edges: [] },
            },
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
            contentHash: 'hash-4',
            publishedAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        }),
      ),
    ).toBe('v3 · draft v4');
    const versioned = definition({
      latestVersionNumber: 3,
      activeVersion: {
        id: 'v2-id',
        definitionId: '11111111-1111-4111-8111-111111111111',
        versionNumber: 2,
        status: 'published',
        spec: {
          schemaVersion: 1,
          meta: { name: 'Audit', tags: [] },
          inputs: {},
          outputs: {},
          phases: [],
          graph: {
            nodes: [
              { id: 'start', type: 'start' },
              { id: 'end', type: 'end' },
            ],
            edges: [{ id: 'e', from: 'start', fromHandle: 'out', to: 'end' }],
          },
        },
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
        contentHash: 'hash',
        publishedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(workflowVersionLabel(versioned)).toBe('v2');
    expect(workflowDefinitionMeta(definition({ runCount: 1 }))).toBe('unpublished · 1 run');
  });

  test('filters runs by workflow, status, origin and query', () => {
    const runs = [
      run(),
      run({
        id: 'run-2',
        status: 'failed',
        origin: 'schedule',
        definitionId: '44444444-4444-4444-8444-444444444444',
        definitionName: 'Release',
        error: { code: 'agent_failed', message: 'boom' },
      }),
    ];
    expect(filterWorkflowRuns(runs)).toHaveLength(2);
    expect(filterWorkflowRuns(runs, { status: 'running' }).map((item) => item.id)).toEqual([
      'run-1',
    ]);
    expect(filterWorkflowRuns(runs, { origin: 'schedule' }).map((item) => item.id)).toEqual([
      'run-2',
    ]);
    expect(
      filterWorkflowRuns(runs, { workflowId: '44444444-4444-4444-8444-444444444444' }),
    ).toHaveLength(1);
    expect(filterWorkflowRuns(runs, { query: 'boom' }).map((item) => item.id)).toEqual(['run-2']);
    expect(filterWorkflowRuns(runs, { status: 'all', origin: 'all' })).toHaveLength(2);
  });

  test('picks the highest-priority active run and ignores terminal runs', () => {
    const runs = [
      run({ id: 'done', status: 'completed' }),
      run({ id: 'failed', status: 'failed' }),
      run({ id: 'queued', status: 'queued' }),
      run({ id: 'paused', status: 'paused' }),
      run({ id: 'waiting', status: 'waiting' }),
    ];
    expect(pickActiveWorkflowRun(runs)?.id).toBe('waiting');
    expect(pickActiveWorkflowRun([...runs, run({ id: 'running', status: 'running' })])?.id).toBe(
      'running',
    );
    expect(pickActiveWorkflowRun(runs.slice(0, 2))).toBeNull();
    expect(pickActiveWorkflowRun(undefined)).toBeNull();
    // Equal priority keeps the first (newest-first list) entry.
    expect(
      pickActiveWorkflowRun([
        run({ id: 'newer', status: 'running' }),
        run({ id: 'older', status: 'running' }),
      ])?.id,
    ).toBe('newer');
  });

  test('formats run labels, origin and metadata', () => {
    expect(workflowRunOriginLabel('board_rule')).toBe('Board rule');
    expect(workflowRunLabel(run({ definitionName: 'Audit' }))).toBe('Audit');
    expect(workflowRunLabel(run())).toBe('Workflow 11111111');
    expect(workflowRunMeta(run({ versionNumber: 3 }))).toBe('UI · v3 · 2 steps');
    expect(
      workflowRunMeta(run({ versionNumber: undefined, usage: { ...run().usage, steps: 0 } })),
    ).toBe('UI · v?');
  });
});
