import { describe, expect, test } from 'bun:test';
import { WorkflowSpecSchema } from '@harnesys/contracts';
import { deriveWorkflowCapabilities } from './workflow-capabilities.ts';
import { WorkflowConflict, WorkflowValidation } from './workflow-definition.error.ts';
import {
  assertValidWorkflowSlug,
  buildWorkflowVersionContent,
  resolveUniqueWorkflowSlug,
  slugifyWorkflowName,
} from './workflow-definition.ts';
import { collectWorkflowSubflowRefs, mapWorkflowSpecAgentIds } from './workflow-export.ts';
import { canonicalWorkflowJson, workflowContentHash } from './workflow-spec.hash.ts';
import { normalizeWorkflowSpec } from './workflow-validation.ts';

const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID_2 = '22222222-2222-4222-8222-222222222222';
const SUBFLOW_ID = '55555555-5555-4555-8555-555555555555';

function richSpec() {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Rich', tags: ['audit'] },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'ask',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'Check',
          tools: ['read', 'bash'],
          workspace: { kind: 'worktree-per-item' },
        },
        {
          id: 'each',
          type: 'foreach',
          items: 'inputs.files',
          maxItems: 10,
          body: {
            nodes: [
              { id: 'body-start', type: 'start' },
              {
                id: 'body-agent',
                type: 'agent',
                agentId: AGENT_ID_2,
                prompt: 'Inner',
                tools: ['read'],
              },
              { id: 'body-script', type: 'script', command: 'echo ok' },
              { id: 'body-end', type: 'end' },
            ],
            edges: [
              { id: 'be1', from: 'body-start', fromHandle: 'out', to: 'body-agent' },
              { id: 'be2', from: 'body-agent', fromHandle: 'out', to: 'body-script' },
              { id: 'be3', from: 'body-script', fromHandle: 'out', to: 'body-end' },
            ],
          },
          workspace: { kind: 'worktree-per-item' },
        },
        { id: 'call', type: 'subflow', workflowId: SUBFLOW_ID, inputs: {} },
        { id: 'gate', type: 'human', kind: 'approval', title: 'Approve' },
        { id: 'issue', type: 'issueOp', operation: 'get', input: {} },
        { id: 'notify', type: 'notify', title: 'Done', text: 'Finished' },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
        { id: 'e2', from: 'ask', fromHandle: 'out', to: 'each' },
        { id: 'e3', from: 'each', fromHandle: 'done', to: 'call' },
        { id: 'e4', from: 'call', fromHandle: 'out', to: 'gate' },
        { id: 'e5', from: 'gate', fromHandle: 'out', to: 'issue' },
        { id: 'e6', from: 'issue', fromHandle: 'out', to: 'notify' },
        { id: 'e7', from: 'notify', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

describe('workflow definition domain', () => {
  test('slug helpers normalize names and resolve suffixes', async () => {
    expect(slugifyWorkflowName('  Audit Files & Routes! ')).toBe('audit-files-routes');
    expect(slugifyWorkflowName('***')).toBe('workflow');
    expect(assertValidWorkflowSlug('audit')).toBe('audit');
    expect(() => assertValidWorkflowSlug('Bad Slug')).toThrow(WorkflowValidation);
    const taken = new Set(['audit', 'audit-2']);
    const slug = await resolveUniqueWorkflowSlug('audit', async (candidate) =>
      taken.has(candidate),
    );
    expect(slug).toBe('audit-3');
  });

  test('resolveUniqueWorkflowSlug fails after exhausting suffixes', async () => {
    await expect(resolveUniqueWorkflowSlug('a', async () => true)).rejects.toThrow(
      WorkflowConflict,
    );
  });

  test('capabilities derive flags, agents, tools and subflows', () => {
    const capabilities = deriveWorkflowCapabilities(richSpec());
    expect(capabilities.agents).toEqual([
      { agentId: AGENT_ID, nodeIds: ['ask'] },
      { agentId: AGENT_ID_2, nodeIds: ['body-agent'] },
    ]);
    expect(capabilities.tools).toEqual(['bash', 'read']);
    expect(capabilities.usesScripts).toBe(true);
    expect(capabilities.usesIssueOps).toBe(true);
    expect(capabilities.usesNotify).toBe(true);
    expect(capabilities.usesHuman).toBe(true);
    expect(capabilities.usesWorktrees).toBe(true);
    expect(capabilities.usesSubflows).toBe(true);
    expect(capabilities.subflowWorkflowIds).toEqual([SUBFLOW_ID]);
  });

  test('capabilities include llm node tools', () => {
    const spec = WorkflowSpecSchema.parse({
      meta: { name: 'LLM tools' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'translate',
            type: 'llm',
            prompt: 'Search and translate',
            tools: ['memory_search', 'github__list_issues'],
          },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'translate' },
          { id: 'e2', from: 'translate', fromHandle: 'out', to: 'done' },
        ],
      },
    });
    const capabilities = deriveWorkflowCapabilities(spec);
    expect(capabilities.tools).toEqual(['github__list_issues', 'memory_search']);
    expect(capabilities.usesTools).toBe(true);
  });

  test('version content packages schemas, capabilities and hash', () => {
    const spec = richSpec();
    const content = buildWorkflowVersionContent(spec);
    expect(content.spec).toBe(spec);
    expect(content.inputSchema).toEqual(spec.inputs);
    expect(content.outputSchema).toEqual(spec.outputs);
    expect(content.contentHash).toBe(workflowContentHash(spec));
    expect(content.contentHash.startsWith('sha256:')).toBe(true);
  });

  test('canonical json sorts keys and rejects non-finite numbers', () => {
    expect(canonicalWorkflowJson({ b: 1, a: [true, null, 'x'] })).toBe(
      '{"a":[true,null,"x"],"b":1}',
    );
    expect(() => canonicalWorkflowJson({ value: Number.NaN })).toThrow(WorkflowValidation);
  });

  test('normalizeWorkflowSpec applies defaults and rejects invalid specs', () => {
    const parsed = normalizeWorkflowSpec({
      meta: { name: 'Minimal' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          { id: 'done', type: 'end' },
        ],
        edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
      },
    });
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.inputs).toEqual({});
    expect(() => normalizeWorkflowSpec({ meta: { name: 'x' }, graph: { nodes: [] } })).toThrow(
      WorkflowValidation,
    );
  });

  test('agent mapping rewrites nested agents and keeps original spec immutable', () => {
    const spec = richSpec();
    const mapped = mapWorkflowSpecAgentIds(spec, {
      [AGENT_ID]: AGENT_ID_2,
      [AGENT_ID_2]: AGENT_ID,
    });
    const capabilities = deriveWorkflowCapabilities(mapped);
    expect(capabilities.agents.map((entry) => entry.agentId).sort()).toEqual(
      [AGENT_ID, AGENT_ID_2].sort(),
    );
    expect(capabilities.agents.find((entry) => entry.agentId === AGENT_ID)?.nodeIds).toEqual([
      'body-agent',
    ]);
    expect(deriveWorkflowCapabilities(spec).agents[0]?.agentId).toBe(AGENT_ID);
  });

  test('subflow refs are collected across nested graphs', () => {
    const spec = WorkflowSpecSchema.parse({
      meta: { name: 'Nested' },
      graph: {
        nodes: [
          { id: 'start', type: 'start' },
          {
            id: 'loop',
            type: 'loop',
            maxIterations: 2,
            until: 'false',
            body: {
              nodes: [
                { id: 'inner-start', type: 'start' },
                { id: 'inner-call', type: 'subflow', workflowId: SUBFLOW_ID, inputs: {} },
                { id: 'inner-end', type: 'end' },
              ],
              edges: [
                { id: 'ie1', from: 'inner-start', fromHandle: 'out', to: 'inner-call' },
                { id: 'ie2', from: 'inner-call', fromHandle: 'out', to: 'inner-end' },
              ],
            },
          },
          { id: 'done', type: 'end' },
        ],
        edges: [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'loop' },
          { id: 'e2', from: 'loop', fromHandle: 'done', to: 'done' },
        ],
      },
    });
    expect(collectWorkflowSubflowRefs(spec)).toEqual([
      { nodeId: 'inner-call', workflowId: SUBFLOW_ID },
    ]);
  });
});
