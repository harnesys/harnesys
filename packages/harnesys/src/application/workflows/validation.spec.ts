import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph } from '@harnesys/contracts';
import { parseWorkflowSpec, validateWorkflowSpec } from './index.ts';

const AGENT_A = '11111111-1111-4111-8111-111111111111';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specWithGraph(value: WorkflowGraph) {
  return { meta: { name: 'Test workflow' }, graph: value };
}

function startEnd() {
  return graph(
    [
      { id: 'start', type: 'start' },
      { id: 'done', type: 'end' },
    ],
    [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
  );
}

function agentNode(id: string, prompt = 'Do the work', extra: Record<string, unknown> = {}) {
  return { id, type: 'agent', prompt, agentId: AGENT_A, ...extra };
}

function linearAgentGraph(count: number, promptFor?: (index: number) => string): WorkflowGraph {
  const nodes: unknown[] = [{ id: 'start', type: 'start' }];
  const edges: unknown[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = `step${index}`;
    nodes.push(agentNode(id, promptFor?.(index) ?? 'Do work'));
    edges.push({
      id: `e-start-${index}`,
      from: index === 0 ? 'start' : `step${index - 1}`,
      fromHandle: 'out',
      to: id,
    });
  }
  nodes.push({ id: 'done', type: 'end' });
  edges.push({ id: 'e-end', from: `step${count - 1}`, fromHandle: 'out', to: 'done' });
  return graph(nodes, edges);
}

function codes(result: ReturnType<typeof validateWorkflowSpec>): string[] {
  return result.issues.map((issue) => issue.code);
}

describe('validateWorkflowSpec structure', () => {
  test('accepts a minimal spec and returns normalized defaults', () => {
    const result = validateWorkflowSpec({ meta: { name: 'Minimal' }, graph: startEnd() });
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.spec?.schemaVersion).toBe(1);
    expect(result.spec?.inputs).toEqual({});
    expect(parseWorkflowSpec({ meta: { name: 'Minimal' }, graph: startEnd() }).phases).toEqual([]);
  });

  test('accepts literal JSON values in end.output and reports node schema errors with fields', () => {
    const endOutput = validateWorkflowSpec({
      meta: { name: 'Literal end output' },
      graph: graph(
        [
          { id: 'start', type: 'start' },
          {
            id: 'done',
            type: 'end',
            output: { ok: false, count: 0, summary: 'done', meta: { approved: false } },
          },
        ],
        [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
      ),
    });
    expect(endOutput.valid).toBe(true);
    expect(endOutput.spec?.graph.nodes[1]).toMatchObject({
      output: { ok: false, count: 0, summary: 'done', meta: { approved: false } },
    });

    const invalid = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'agent', type: 'agent', prompt: false, agentId: AGENT_A },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'agent' },
            { id: 'e2', from: 'agent', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(invalid.valid).toBe(false);
    const issue = invalid.issues.find((entry) => entry.code === 'schema_invalid');
    expect(issue?.nodeId).toBe('agent');
    expect(issue?.path).toEqual(['graph', 'nodes', 1, 'prompt']);
    expect(issue?.message).toContain('expected string');
    expect(issue?.message).toContain('received boolean');
  });

  test('gives educational issues for stringified spec, missing fields and unknown node types', () => {
    const stringified = validateWorkflowSpec(
      JSON.stringify({
        meta: { name: 'Stringified' },
        graph: startEnd(),
      }),
    );
    expect(stringified.valid).toBe(false);
    const stringIssue = stringified.issues[0];
    expect(stringIssue?.code).toBe('schema_invalid');
    expect(stringIssue?.message).toContain('JSON string');
    expect(stringIssue?.action).toContain('do not quote or escape the object');

    const missingMeta = validateWorkflowSpec({ graph: startEnd() });
    expect(missingMeta.valid).toBe(false);
    const metaIssue = missingMeta.issues.find((issue) => issue.path.join('.') === 'meta');
    expect(metaIssue?.message).toContain('meta: required');
    expect(metaIssue?.action).toContain('spec.meta');

    const unknownNode = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'oops', type: 'agnt' },
            { id: 'done', type: 'end' },
          ],
          [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
        ),
      ),
    );
    expect(unknownNode.valid).toBe(false);
    const typeIssue = unknownNode.issues.find(
      (issue) => issue.path.join('.') === 'graph.nodes.1.type',
    );
    expect(typeIssue?.message).toContain('unknown type "agnt"');
    expect(typeIssue?.message).toContain('allowed types');
    expect(typeIssue?.action).toContain('Change node.type');
  });

  test('explains fail.code accepts WORKFLOW_ERROR_CODES or kebab-case slugs, not underscores', () => {
    const invalid = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'stop', type: 'fail', code: 'loop_exhausted', message: 'No more retries' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'stop' },
            { id: 'e2', from: 'stop', fromHandle: 'error', to: 'done' },
          ],
        ),
      ),
    );
    expect(invalid.valid).toBe(false);
    const issue = invalid.issues.find(
      (entry) => entry.code === 'schema_invalid' && entry.path.join('.') === 'graph.nodes.1.code',
    );
    expect(issue?.nodeId).toBe('stop');
    expect(issue?.message).toContain('WORKFLOW_ERROR_CODES');
    expect(issue?.message).toContain('kebab-case');
    expect(issue?.message).toContain('loop_exhausted');
    expect(issue?.action).toContain('loop-exhausted');
    expect(issue?.action).toContain('agent_failed');

    const valid = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'stop', type: 'fail', code: 'loop-exhausted', message: 'No more retries' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'stop' },
            { id: 'e2', from: 'stop', fromHandle: 'error', to: 'done' },
          ],
        ),
      ),
    );
    expect(valid.valid).toBe(true);
  });

  test('reports duplicate node ids and invalid handles with node paths', () => {
    const duplicate = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'start', type: 'start' },
            { id: 'done', type: 'end' },
          ],
          [],
        ),
      ),
    );
    expect(duplicate.valid).toBe(false);
    const duplicateIssue = duplicate.issues.find((issue) => issue.code === 'duplicate_node_id');
    expect(duplicateIssue?.nodeId).toBe('start');
    expect(duplicateIssue?.path).toEqual(['graph', 'nodes', 1, 'id']);

    const handle = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'done', type: 'end' },
          ],
          [{ id: 'e1', from: 'start', fromHandle: 'error', to: 'done' }],
        ),
      ),
    );
    expect(handle.valid).toBe(false);
    expect(codes(handle)).toContain('edge_handle_invalid');
    expect(handle.issues[0]?.nodeId).toBe('start');
  });

  test('accepts branch case handles and warns when default edge is missing', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'route',
              type: 'branch',
              cases: [
                { id: 'pass', when: 'inputs.ok' },
                { id: 'fail', when: '!inputs.ok' },
              ],
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'route' },
            { id: 'e2', from: 'route', fromHandle: 'case:pass', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(true);
    expect(result.issues.some((issue) => issue.code === 'branch_no_default')).toBe(true);
    expect(result.issues.find((issue) => issue.code === 'branch_no_default')?.severity).toBe(
      'warning',
    );
  });

  test('warns when container outcome handles are missing', () => {
    const body = graph(
      [
        { id: 'inner_start', type: 'start' },
        { id: 'inner_end', type: 'end' },
      ],
      [{ id: 'inner_edge', from: 'inner_start', fromHandle: 'out', to: 'inner_end' }],
    );
    const result = validateWorkflowSpec({
      meta: { name: 'Container warnings' },
      inputs: { type: 'object', properties: { items: { type: 'array' } } },
      graph: graph(
        [
          { id: 'start', type: 'start' },
          { id: 'fan', type: 'foreach', items: 'inputs.items', body },
          { id: 'retry', type: 'loop', maxIterations: 3, until: 'true', body },
          {
            id: 'both',
            type: 'parallel',
            branches: [{ id: 'left', graph: body }],
          },
          { id: 'done', type: 'end' },
        ],
        [
          { id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' },
          { id: 'e2', from: 'fan', fromHandle: 'done', to: 'retry' },
          { id: 'e3', from: 'retry', fromHandle: 'done', to: 'both' },
          { id: 'e4', from: 'both', fromHandle: 'done', to: 'done' },
        ],
      ),
    });
    expect(result.valid).toBe(true);
    const warnings = result.issues.filter((issue) => issue.severity === 'warning');
    expect(warnings.map((issue) => issue.code)).toEqual([
      'foreach_no_empty',
      'foreach_no_error',
      'loop_no_exhausted',
      'loop_no_error',
      'parallel_no_error',
    ]);
    expect(warnings.every((issue) => (issue.action?.trim().length ?? 0) > 0)).toBe(true);

    const deadEnd = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'fan', type: 'foreach', items: 'inputs.items', body },
            { id: 'done', type: 'end' },
          ],
          [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' }],
        ),
      ),
    );
    expect(codes(deadEnd)).toContain('node_dead_end');
    expect(codes(deadEnd).some((code) => code.startsWith('foreach_no_'))).toBe(false);
  });

  test('rejects ambiguous outgoing edges from the same handle', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'mid', type: 'note', text: 'hi' },
            { id: 'done', type: 'end' },
            { id: 'done2', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'mid' },
            { id: 'e2', from: 'mid', fromHandle: 'out', to: 'done' },
            { id: 'e3', from: 'mid', fromHandle: 'out', to: 'done2' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'edge_ambiguous')).toBe(true);
  });

  test('rejects cycles and unreachable nodes', () => {
    const cycle = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'x', type: 'note', text: 'x' },
            { id: 'y', type: 'note', text: 'y' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'x' },
            { id: 'e2', from: 'x', fromHandle: 'out', to: 'y' },
            { id: 'e3', from: 'y', fromHandle: 'out', to: 'x' },
            { id: 'e4', from: 'y', fromHandle: 'error', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(cycle)).toContain('graph_cycle');

    const unreachable = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'orphan', type: 'note', text: 'never' },
            { id: 'done', type: 'end' },
          ],
          [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
        ),
      ),
    );
    expect(unreachable.valid).toBe(false);
    const orphan = unreachable.issues.find((issue) => issue.code === 'unreachable_node');
    expect(orphan?.nodeId).toBe('orphan');
    expect(orphan?.path).toEqual(['graph', 'nodes', 1]);
  });

  test('accepts modeId on agent nodes without indexing it as an unknown field', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            agentNode('work', 'Do work', { modeId: 'review' }),
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
            { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.spec?.graph.nodes[1]).toMatchObject({ type: 'agent', modeId: 'review' });
  });

  test('maps schema validation errors to node field paths', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            agentNode('work', 'Do work', {
              outputSchema: {
                type: 'object',
                properties: { ok: { type: 'boolean' } },
                required: ['missing'],
                additionalProperties: false,
              },
            }),
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
            { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    const issue = result.issues.find((entry) => entry.nodeId === 'work');
    expect(issue?.path[0]).toBe('graph');
    expect(issue?.path).toContain('outputSchema');
    expect(issue?.message).toContain('missing');
  });

  test('rejects unknown phases', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'work', type: 'note', text: 'x', phase: 'ghost' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'work' },
            { id: 'e2', from: 'work', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.message.includes('ghost'))).toBe(true);
  });

  test('accepts non-reserved script env keys and rejects HARNESYS_* override attempts', () => {
    const scriptSpec = (env: Record<string, string>) =>
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'shell', type: 'script', command: 'echo hi', env },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'shell' },
            { id: 'e2', from: 'shell', fromHandle: 'out', to: 'done' },
          ],
        ),
      );

    const valid = validateWorkflowSpec(scriptSpec({ INPUT_PATH: 'src', OTHER_KEY: 'ok' }));
    expect(valid.valid).toBe(true);
    expect(valid.issues).toEqual([]);

    const reserved = validateWorkflowSpec(
      scriptSpec({
        HARNESYS_WORKFLOW_RUN_ID: 'spoofed',
        HARNESYS_WORKFLOW_ORG_ID: 'spoofed-org',
        SAFE_KEY: 'ok',
      }),
    );
    expect(reserved.valid).toBe(false);
    const reservedIssues = reserved.issues.filter((issue) => issue.code === 'env_key_reserved');
    expect(reservedIssues).toHaveLength(2);
    expect(reservedIssues.map((issue) => issue.path)).toEqual([
      ['graph', 'nodes', 1, 'env', 'HARNESYS_WORKFLOW_ORG_ID'],
      ['graph', 'nodes', 1, 'env', 'HARNESYS_WORKFLOW_RUN_ID'],
    ]);
    expect(reservedIssues.every((issue) => issue.nodeId === 'shell')).toBe(true);
    expect(reservedIssues.every((issue) => issue.severity === 'error')).toBe(true);
    expect(reservedIssues[0]?.action).toContain('HARNESYS_WORKFLOW_ORG_ID');
    expect(
      reservedIssues.every((issue) => typeof issue.action === 'string' && issue.action.length > 0),
    ).toBe(true);
  });

  test('validates issueOp inputs per operation while allowing templates', () => {
    const issueSpec = (node: Record<string, unknown>) =>
      specWithGraph(
        graph(
          [{ id: 'start', type: 'start' }, node, { id: 'done', type: 'end' }],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: String(node.id) },
            { id: 'e2', from: String(node.id), fromHandle: 'out', to: 'done' },
          ],
        ),
      );
    const validWait = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'create',
              type: 'issueOp',
              operation: 'create',
              input: { boardId: AGENT_A, title: 'Card' },
            },
            {
              id: 'wait',
              type: 'issueOp',
              operation: 'wait',
              input: {
                issueId: '{{ steps.create.output.issue.id }}',
                mode: 'all',
                until: 'closed',
              },
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'create' },
            { id: 'e2', from: 'create', fromHandle: 'out', to: 'wait' },
            { id: 'e3', from: 'wait', fromHandle: 'out', to: 'done' },
          ],
        ),
      ),
    );
    expect(validWait.valid).toBe(true);

    const validCreate = validateWorkflowSpec(
      issueSpec({
        id: 'create',
        type: 'issueOp',
        operation: 'create',
        input: {
          boardId: 'c5ee5d0f-700e-4588-9799-d656e7a8d847',
          title: 'Card {{ inputs.name }}',
          statusKey: 'blocked',
        },
      }),
    );
    expect(validCreate.valid).toBe(true);

    const missingBoard = validateWorkflowSpec(
      issueSpec({ id: 'create', type: 'issueOp', operation: 'create', input: { title: 'Card' } }),
    );
    expect(missingBoard.valid).toBe(false);
    expect(
      missingBoard.issues.some(
        (issue) =>
          issue.code === 'issue_op_input_invalid' &&
          issue.path.join('.') === 'graph.nodes.1.input.boardId',
      ),
    ).toBe(true);

    const badWait = validateWorkflowSpec(
      issueSpec({
        id: 'wait',
        type: 'issueOp',
        operation: 'wait',
        input: { issueIds: ['not-a-uuid'], bogus: true },
      }),
    );
    expect(badWait.valid).toBe(false);
    const codes = badWait.issues
      .filter((issue) => issue.code === 'issue_op_input_invalid')
      .map((issue) => issue.path.join('.'));
    expect(codes.some((path) => path.endsWith('.bogus'))).toBe(true);
    expect(badWait.issues.every((issue) => typeof issue.action === 'string')).toBe(true);
  });

  test('validates script custom input templates and keeps multiline templates valid', () => {
    const scriptSpec = (input: unknown) =>
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { id: 'shell', type: 'script', command: 'cat', input },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'shell' },
            { id: 'e2', from: 'shell', fromHandle: 'out', to: 'done' },
          ],
        ),
      );
    expect(validateWorkflowSpec(scriptSpec({ name: '{{ inputs.name }}' })).valid).toBe(true);
    const bad = validateWorkflowSpec(scriptSpec({ name: '{{ steps.missing.output.x }}' }));
    expect(bad.valid).toBe(false);
    expect(bad.issues.some((issue) => issue.code === 'unknown_step_reference')).toBe(true);
  });

  test('attaches a deterministic action to every validation issue', () => {
    const cases = [
      validateWorkflowSpec({ meta: { name: 'No start' }, graph: { nodes: [], edges: [] } }),
      validateWorkflowSpec(
        specWithGraph(
          graph(
            [
              { id: 'start', type: 'start' },
              { id: 'done', type: 'end' },
            ],
            [{ id: 'e1', from: 'start', fromHandle: 'error', to: 'done' }],
          ),
        ),
      ),
      validateWorkflowSpec(
        specWithGraph(linearAgentGraph(1, () => 'Use {{ steps.ghost.output }}')),
      ),
      validateWorkflowSpec(
        specWithGraph(
          graph(
            [
              { id: 'start', type: 'start' },
              {
                id: 'loop',
                type: 'loop',
                maxIterations: 3,
                body: graph(
                  [
                    { id: 'bs', type: 'start' },
                    { id: 'be', type: 'end' },
                  ],
                  [{ id: 'b', from: 'bs', fromHandle: 'out', to: 'be' }],
                ),
              },
              { id: 'done', type: 'end' },
            ],
            [
              { id: 'e1', from: 'start', fromHandle: 'out', to: 'loop' },
              { id: 'e2', from: 'loop', fromHandle: 'done', to: 'done' },
            ],
          ),
        ),
      ),
      validateWorkflowSpec(
        specWithGraph(
          graph(
            [
              { id: 'start', type: 'start' },
              {
                id: 'shell',
                type: 'script',
                command: 'echo hi',
                env: { HARNESYS_WORKFLOW_RUN_ID: 'spoofed' },
              },
              { id: 'done', type: 'end' },
            ],
            [
              { id: 'e1', from: 'start', fromHandle: 'out', to: 'shell' },
              { id: 'e2', from: 'shell', fromHandle: 'out', to: 'done' },
            ],
          ),
        ),
      ),
      validateWorkflowSpec({ meta: { name: 'Bad schema' }, graph: { nodes: 'nope' } }),
    ];
    for (const result of cases) {
      expect(result.valid).toBe(false);
      expect(result.issues.length).toBeGreaterThan(0);
      for (const issue of result.issues) {
        expect(typeof issue.action).toBe('string');
        expect(issue.action?.trim().length ?? 0).toBeGreaterThan(0);
      }
    }
    const missingStart = cases[0]?.issues.find((issue) => issue.code === 'start_count');
    expect(missingStart?.action).toBe('Keep exactly one node of type "start" in every graph.');
    const badHandle = cases[1]?.issues.find((issue) => issue.code === 'edge_handle_invalid');
    expect(badHandle?.action).toContain('handle');
    const reservedIssue = cases[4]?.issues.find((issue) => issue.code === 'env_key_reserved');
    expect(reservedIssue?.action).toContain('HARNESYS_WORKFLOW_RUN_ID');
    const schemaIssue = cases[5]?.issues.find((issue) => issue.code === 'schema_invalid');
    expect(schemaIssue?.action).toContain('spec.graph.nodes');
  });
});
