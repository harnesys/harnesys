import { describe, expect, test } from 'bun:test';
import type { WorkflowGraph } from '@harnesys/contracts';
import { validateWorkflowSpec } from './index.ts';

const AGENT_A = '11111111-1111-4111-8111-111111111111';

function graph(nodes: unknown[], edges: unknown[]): WorkflowGraph {
  return { nodes, edges } as WorkflowGraph;
}

function specWithGraph(value: WorkflowGraph) {
  return { meta: { name: 'Test workflow' }, graph: value };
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

describe('validateWorkflowSpec references and scopes', () => {
  test('accepts references to preceding steps in templates', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        linearAgentGraph(2, (index) =>
          index === 0 ? 'Discover' : 'Use {{ steps.step0.output.summary }}',
        ),
      ),
    );
    expect(result.valid).toBe(true);
  });

  test('rejects forward, unknown and self step references', () => {
    const forward = validateWorkflowSpec(
      specWithGraph(
        linearAgentGraph(2, (index) =>
          index === 0 ? 'Use {{ steps.step1.output }}' : 'Use {{ steps.step0.output }}',
        ),
      ),
    );
    expect(forward.valid).toBe(false);
    const forwardIssue = forward.issues.find(
      (issue) => issue.code === 'step_reference_not_preceding',
    );
    expect(forwardIssue?.nodeId).toBe('step0');
    expect(forwardIssue?.path).toContain('prompt');

    const unknown = validateWorkflowSpec(
      specWithGraph(linearAgentGraph(1, () => 'Use {{ steps.ghost.output }}')),
    );
    expect(codes(unknown)).toContain('unknown_step_reference');

    const self = validateWorkflowSpec(
      specWithGraph(linearAgentGraph(1, () => 'Use {{ steps.step0.output }}')),
    );
    expect(codes(self)).toContain('step_reference_not_preceding');
  });

  test('rejects non-reference template expressions and out-of-scope variables', () => {
    const invalidTemplate = validateWorkflowSpec(
      specWithGraph(linearAgentGraph(1, () => 'Value {{ inputs.count + 1 }}')),
    );
    expect(codes(invalidTemplate)).toContain('template_expression_invalid');

    const itemOutside = validateWorkflowSpec(
      specWithGraph(linearAgentGraph(1, () => 'Item {{ item.name }}')),
    );
    const issue = itemOutside.issues.find((entry) => entry.code === 'scope_variable_unavailable');
    expect(issue?.nodeId).toBe('step0');
    expect(issue?.message).toContain('item');
  });

  test('validates foreach variables only inside the body and itemKey context', () => {
    const valid = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'audit',
              type: 'foreach',
              items: 'inputs.files',
              itemKey: 'item.path',
              concurrency: 'inputs.concurrency',
              body: graph(
                [
                  { id: 'body-start', type: 'start' },
                  agentNode('verify', 'Verify {{ item.name }} #{{ index }} of {{ inputs.total }}'),
                  { id: 'body-end', type: 'end' },
                ],
                [
                  { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'verify' },
                  { id: 'b2', from: 'verify', fromHandle: 'out', to: 'body-end' },
                ],
              ),
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
            { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
            { id: 'e3', from: 'audit', fromHandle: 'empty', to: 'done' },
          ],
        ),
      ),
    );
    expect(valid.valid).toBe(true);

    const invalidItems = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'audit',
              type: 'foreach',
              items: 'item.files',
              body: graph(
                [
                  { id: 'body-start', type: 'start' },
                  { id: 'body-end', type: 'end' },
                ],
                [{ id: 'b1', from: 'body-start', fromHandle: 'out', to: 'body-end' }],
              ),
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'audit' },
            { id: 'e2', from: 'audit', fromHandle: 'done', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(invalidItems)).toContain('scope_variable_unavailable');
  });

  test('validates loop iteration scope and body step references in conditions', () => {
    const loopNode = {
      id: 'fix',
      type: 'loop',
      until: 'steps.work.output.done && iteration < 5',
      maxIterations: 5,
      body: graph(
        [
          { id: 'body-start', type: 'start' },
          agentNode('work', 'Attempt {{ iteration }}'),
          { id: 'body-end', type: 'end' },
        ],
        [
          { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'work' },
          { id: 'b2', from: 'work', fromHandle: 'out', to: 'body-end' },
        ],
      ),
    };
    const valid = validateWorkflowSpec(
      specWithGraph(
        graph(
          [{ id: 'start', type: 'start' }, loopNode, { id: 'done', type: 'end' }],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'fix' },
            { id: 'e2', from: 'fix', fromHandle: 'done', to: 'done' },
            { id: 'e3', from: 'fix', fromHandle: 'exhausted', to: 'done' },
          ],
        ),
      ),
    );
    expect(valid.valid).toBe(true);

    const invalid = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            { ...loopNode, until: 'steps.missing.output.done' },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'fix' },
            { id: 'e2', from: 'fix', fromHandle: 'done', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(invalid)).toContain('unknown_step_reference');
  });

  test('validates loop condition dominance, while body refs and JS syntax', () => {
    const loop = (body: WorkflowGraph, until: string, extra: Record<string, unknown> = {}) => ({
      id: 'loop',
      type: 'loop',
      until,
      maxIterations: 3,
      body,
      ...extra,
    });
    const branchBody = graph(
      [
        { id: 'body-start', type: 'start' },
        { id: 'route', type: 'branch', cases: [{ id: 'yes', when: 'true' }] },
        agentNode('gate', 'Gate'),
        agentNode('skip', 'Skip'),
        { id: 'body-end', type: 'end' },
      ],
      [
        { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'route' },
        { id: 'b2', from: 'route', fromHandle: 'case:yes', to: 'gate' },
        { id: 'b3', from: 'route', fromHandle: 'default', to: 'skip' },
        { id: 'b4', from: 'gate', fromHandle: 'out', to: 'body-end' },
        { id: 'b5', from: 'skip', fromHandle: 'out', to: 'body-end' },
      ],
    );
    const conditionOutsideDominator = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            loop(branchBody, 'steps.gate.output.ok'),
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'loop' },
            { id: 'e2', from: 'loop', fromHandle: 'done', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(conditionOutsideDominator)).toContain('step_reference_not_preceding');

    const linearBody = graph(
      [
        { id: 'body-start', type: 'start' },
        agentNode('work', 'Work'),
        { id: 'body-end', type: 'end' },
      ],
      [
        { id: 'b1', from: 'body-start', fromHandle: 'out', to: 'work' },
        { id: 'b2', from: 'work', fromHandle: 'out', to: 'body-end' },
      ],
    );
    const whileBodyRef = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            loop(linearBody, 'true', { while: 'steps.work.status === "ok"' }),
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'loop' },
            { id: 'e2', from: 'loop', fromHandle: 'done', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(whileBodyRef)).toContain('step_reference_not_preceding');

    const badSyntax = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'route',
              type: 'branch',
              cases: [{ id: 'yes', when: 'inputs.n === && 1' }],
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'route' },
            { id: 'e2', from: 'route', fromHandle: 'default', to: 'done' },
          ],
        ),
      ),
    );
    expect(codes(badSyntax)).toContain('expression_compile_failed');
  });

  test('reports unknown fields with did-you-mean and keeps JSON Schema actions specific', () => {
    const agentSpec = (node: Record<string, unknown>) =>
      specWithGraph(
        graph(
          [{ id: 'start', type: 'start' }, node, { id: 'done', type: 'end' }],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: String(node.id) },
            { id: 'e2', from: String(node.id), fromHandle: 'out', to: 'done' },
          ],
        ),
      );
    const typo = validateWorkflowSpec(
      agentSpec({ id: 'work', type: 'agent', agentId: AGENT_A, promt: 'do it' }),
    );
    const unknown = typo.issues.find((issue) => issue.code === 'unknown_field');
    expect(unknown?.path).toEqual(['graph', 'nodes', 1, 'promt']);
    expect(unknown?.message).toContain('did you mean "prompt"?');

    const withExtra = validateWorkflowSpec({
      ...agentSpec({ id: 'work', type: 'agent', agentId: AGENT_A, prompt: 'ok', bogusField: 1 }),
      bogusTop: true,
    });
    expect(withExtra.issues.filter((issue) => issue.code === 'unknown_field')).toHaveLength(2);

    const badSchema = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            agentNode('work', 'Work', {
              outputSchema: { type: 'object', properties: { a: { type: 'nope' } } },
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
    const schemaIssue = badSchema.issues.find((issue) =>
      issue.message.includes('JSON Schema type'),
    );
    expect(schemaIssue?.action).toContain('JSON Schema');
    expect(schemaIssue?.action).not.toContain('Set node.type');
  });

  test('rejects sibling references across parallel branches', () => {
    const result = validateWorkflowSpec(
      specWithGraph(
        graph(
          [
            { id: 'start', type: 'start' },
            {
              id: 'fan',
              type: 'parallel',
              branches: [
                {
                  id: 'left',
                  graph: graph(
                    [
                      { id: 's1', type: 'start' },
                      agentNode('leftwork', 'Left'),
                      { id: 'e1', type: 'end' },
                    ],
                    [
                      { id: 'l1', from: 's1', fromHandle: 'out', to: 'leftwork' },
                      { id: 'l2', from: 'leftwork', fromHandle: 'out', to: 'e1' },
                    ],
                  ),
                },
                {
                  id: 'right',
                  graph: graph(
                    [
                      { id: 's2', type: 'start' },
                      agentNode('rightwork', "Use {{ steps['leftwork'].output }}"),
                      { id: 'e2', type: 'end' },
                    ],
                    [
                      { id: 'r1', from: 's2', fromHandle: 'out', to: 'rightwork' },
                      { id: 'r2', from: 'rightwork', fromHandle: 'out', to: 'e2' },
                    ],
                  ),
                },
              ],
            },
            { id: 'done', type: 'end' },
          ],
          [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'fan' },
            { id: 'e2', from: 'fan', fromHandle: 'done', to: 'done' },
          ],
        ),
      ),
    );
    expect(result.valid).toBe(false);
    expect(codes(result)).toContain('step_reference_not_preceding');
  });
});
