import { describe, expect, test } from 'bun:test';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
  WORKFLOW_ID,
} from './workflow-spec.fixtures.ts';

describe('workflow agent mode binding', () => {
  test('agent step passes node modeId to the step runner and omits it when unset', async () => {
    const h = createRuntimeHarness();
    h.agents.add(h.orgId, AGENT_ID, 'Worker');
    const spec = makeSpec({
      inputs: { type: 'object' },
      nodes: [
        startNode(),
        {
          id: 'with-mode',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'a',
          modeId: 'review',
          skills: ['review'],
        },
        { id: 'without-mode', type: 'agent', agentId: AGENT_ID, prompt: 'b' },
        endNode(),
      ],
      edges: [
        edge('start', 'with-mode'),
        edge('with-mode', 'without-mode'),
        edge('without-mode', 'end'),
      ],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => h.agentSteps.requests.length === 2);
    await h.driveUntil(async () => (await h.run(run.id)).status === 'completed');
    expect(h.agentSteps.requests[0]?.modeId).toBe('review');
    expect(h.agentSteps.requests[0]?.skills).toEqual(['review']);
    expect(h.agentSteps.requests[1]?.modeId).toBeUndefined();
    expect(h.agentSteps.requests[1]?.skills).toBeUndefined();
  });
});
