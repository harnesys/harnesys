import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import {
  canonicalJson,
  collectDownstreamNodeIds,
  compileWorkflow,
  computeStepInputHash,
  decideStepReplay,
  hashWorkflowValue,
  parseWorkflowSpec,
  planStepInvalidation,
  sha256Hex,
} from './index.ts';

function nodeOf(input: Record<string, unknown>): WorkflowNode {
  return { id: 'n', ...input } as WorkflowNode;
}

const agent = nodeOf({
  type: 'agent',
  prompt: 'Do work',
  agentId: '11111111-1111-4111-8111-111111111111',
});

describe('hashing', () => {
  test('computes SHA-256 test vectors', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  test('canonicalizes JSON deterministically', () => {
    expect(canonicalJson({ b: 1, a: [{ z: 2, y: undefined }] })).toBe('{"a":[{"z":2}],"b":1}');
    expect(canonicalJson(undefined)).toBe('null');
    expect(canonicalJson([Number.NaN, -0, false])).toBe('[null,0,false]');
    expect(hashWorkflowValue({ b: 1, a: 2 })).toBe(hashWorkflowValue({ a: 2, b: 1 }));
    expect(hashWorkflowValue({ a: 1 })).not.toBe(hashWorkflowValue({ a: 2 }));
  });

  test('hash of step input includes node logic and input but ignores label', () => {
    const base = computeStepInputHash({ node: agent, input: { x: 1 } });
    const relabeled = computeStepInputHash({
      node: { ...agent, label: 'Renamed' },
      input: { x: 1 },
    });
    const changedInput = computeStepInputHash({ node: agent, input: { x: 2 } });
    const changedNode = computeStepInputHash({
      node: { ...agent, prompt: 'Different' } as WorkflowNode,
      input: { x: 1 },
    });
    expect(relabeled).toBe(base);
    expect(changedInput).not.toBe(base);
    expect(changedNode).not.toBe(base);
  });
});

describe('decideStepReplay', () => {
  const pathKey = 'root/agent:n';
  const baseInput = { x: 1 };
  const inputHash = computeStepInputHash({ node: agent, input: baseInput });
  const record = {
    pathKey,
    nodeId: 'n',
    status: 'ok' as const,
    inputHash,
    output: { ok: true },
  };

  test('reuses completed steps with the same input and node', () => {
    expect(decideStepReplay({ existing: record, pathKey, node: agent, input: baseInput })).toEqual({
      kind: 'reuse',
      pathKey,
      output: { ok: true },
    });
  });

  test('returns execute decisions for new, changed, failed and cancelled steps', () => {
    expect(decideStepReplay({ pathKey, node: agent, input: baseInput })).toEqual({
      kind: 'execute',
      pathKey,
      reason: 'new',
    });
    expect(decideStepReplay({ existing: record, pathKey, node: agent, input: { x: 2 } })).toEqual({
      kind: 'execute',
      pathKey,
      reason: 'input-changed',
    });
    expect(
      decideStepReplay({
        existing: { ...record, nodeId: 'other' },
        pathKey,
        node: agent,
        input: baseInput,
      }),
    ).toEqual({ kind: 'execute', pathKey, reason: 'input-changed' });
    expect(
      decideStepReplay({
        existing: { ...record, status: 'failed' },
        pathKey,
        node: agent,
        input: baseInput,
      }),
    ).toEqual({ kind: 'execute', pathKey, reason: 'previous-failed' });
    expect(
      decideStepReplay({
        existing: { ...record, status: 'cancelled' },
        pathKey,
        node: agent,
        input: baseInput,
      }),
    ).toEqual({ kind: 'execute', pathKey, reason: 'previous-cancelled' });
    expect(
      decideStepReplay({
        existing: { ...record, status: 'queued' },
        pathKey,
        node: agent,
        input: baseInput,
      }),
    ).toEqual({ kind: 'execute', pathKey, reason: 'not-settled' });
  });

  test('waits on active steps and surfaces indeterminate steps without auto retry', () => {
    for (const status of ['running', 'waiting', 'waiting_capacity'] as const) {
      expect(
        decideStepReplay({
          existing: { ...record, status },
          pathKey,
          node: agent,
          input: baseInput,
        }),
      ).toEqual({ kind: 'await', pathKey, status });
    }
    expect(
      decideStepReplay({
        existing: {
          ...record,
          status: 'indeterminate',
          error: { code: 'indeterminate', message: 'unknown' },
        },
        pathKey,
        node: agent,
        input: baseInput,
      }),
    ).toEqual({
      kind: 'indeterminate',
      pathKey,
      error: { code: 'indeterminate', message: 'unknown' },
    });
  });
});

function parallelSpec(): WorkflowSpec {
  return parseWorkflowSpec({
    meta: { name: 'Parallel' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'a', type: 'agent', prompt: 'A', agentId: '11111111-1111-4111-8111-111111111111' },
        {
          id: 'fan',
          type: 'parallel',
          branches: [
            {
              id: 'left',
              graph: {
                nodes: [
                  { id: 's1', type: 'start' },
                  {
                    id: 'l',
                    type: 'agent',
                    prompt: 'L',
                    agentId: '11111111-1111-4111-8111-111111111111',
                  },
                  { id: 'e1', type: 'end' },
                ],
                edges: [
                  { id: 'l1', from: 's1', fromHandle: 'out', to: 'l' },
                  { id: 'l2', from: 'l', fromHandle: 'out', to: 'e1' },
                ],
              },
            },
            {
              id: 'right',
              graph: {
                nodes: [
                  { id: 's2', type: 'start' },
                  {
                    id: 'r',
                    type: 'agent',
                    prompt: 'R',
                    agentId: '11111111-1111-4111-8111-111111111111',
                  },
                  { id: 'e2', type: 'end' },
                ],
                edges: [
                  { id: 'r1', from: 's2', fromHandle: 'out', to: 'r' },
                  { id: 'r2', from: 'r', fromHandle: 'out', to: 'e2' },
                ],
              },
            },
          ],
        },
        { id: 'b', type: 'agent', prompt: 'B', agentId: '11111111-1111-4111-8111-111111111111' },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'a' },
        { id: 'e2', from: 'a', fromHandle: 'out', to: 'fan' },
        { id: 'e3', from: 'fan', fromHandle: 'done', to: 'b' },
        { id: 'e4', from: 'b', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

describe('invalidation', () => {
  const plan = compileWorkflow(parallelSpec());
  const stepRecord = (pathKey: string, nodeId: string) => ({
    pathKey,
    nodeId,
    status: 'ok' as const,
    inputHash: `hash-${nodeId}`,
  });

  test('propagates downstream changes through containers without touching sibling branches', () => {
    const all = collectDownstreamNodeIds(plan, ['l']);
    expect(all.has('l')).toBe(true);
    expect(all.has('fan')).toBe(true);
    expect(all.has('b')).toBe(true);
    expect(all.has('r')).toBe(false);
    expect(all.has('a')).toBe(false);

    const containerChange = collectDownstreamNodeIds(plan, ['fan']);
    expect(containerChange.has('fan')).toBe(true);
    expect(containerChange.has('l')).toBe(true);
    expect(containerChange.has('r')).toBe(true);
    expect(containerChange.has('b')).toBe(true);
    expect(containerChange.has('a')).toBe(false);

    const steps = [
      stepRecord('root/agent:a', 'a'),
      stepRecord('root/parallel:fan/branch:left/agent:l', 'l'),
      stepRecord('root/parallel:fan/branch:right/agent:r', 'r'),
      stepRecord('root/parallel:fan', 'fan'),
      stepRecord('root/agent:b', 'b'),
    ];
    const result = planStepInvalidation({ previousSteps: steps, plan, changedNodeIds: ['l'] });
    expect(result.invalidatedPathKeys.sort()).toEqual(
      ['root/agent:b', 'root/parallel:fan', 'root/parallel:fan/branch:left/agent:l'].sort(),
    );
    expect(result.reusablePathKeys.sort()).toEqual(
      ['root/agent:a', 'root/parallel:fan/branch:right/agent:r'].sort(),
    );
    expect(result.reasons['root/parallel:fan']).toBe('node-changed');
  });

  test('invalidates specific container item path descendants', () => {
    const steps = [
      stepRecord('root/foreach:audit[11]/agent:verify', 'verify'),
      stepRecord('root/foreach:audit[12]/agent:verify', 'verify'),
      stepRecord('root/foreach:audit[12]', 'audit'),
      stepRecord('root/agent:summary', 'summary'),
    ];
    const result = planStepInvalidation({
      previousSteps: steps,
      changedPathKeys: ['root/foreach:audit[12]'],
    });
    expect(result.invalidatedPathKeys).toEqual([
      'root/foreach:audit[12]/agent:verify',
      'root/foreach:audit[12]',
    ]);
    expect(result.reusablePathKeys).toEqual([
      'root/foreach:audit[11]/agent:verify',
      'root/agent:summary',
    ]);
    expect(result.reasons['root/foreach:audit[12]']).toBe('path-changed');
  });
});
