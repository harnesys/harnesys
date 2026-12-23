import { describe, expect, test } from 'bun:test';
import type { WorkflowNode } from '@harnesys/contracts';
import { validateWorkflowSpecWithActions } from 'harnesys';
import { createRuntimeHarness } from './workflow-runtime.fixture.ts';
import { edge, endNode, makeSpec, startNode, WORKFLOW_ID } from './workflow-spec.fixtures.ts';

describe('workflow action handlers', () => {
  test('fail node renders templates in details and input snapshot', async () => {
    const h = createRuntimeHarness();
    const spec = makeSpec({
      inputs: {
        type: 'object',
        properties: { mode: { type: 'string' }, reason: { type: 'string' } },
        required: ['mode', 'reason'],
      },
      nodes: [
        startNode(),
        {
          id: 'stop',
          type: 'fail',
          code: 'agent_failed',
          message: 'failed {{ inputs.reason }}',
          details: { mode: '{{ inputs.mode }}', nested: ['{{ inputs.mode }}'], keep: 1 },
        },
        endNode(),
      ],
      edges: [edge('start', 'stop'), edge('stop', 'end')],
    });
    h.registerWorkflow(WORKFLOW_ID, spec);
    const run = await h.start(WORKFLOW_ID, { mode: 'strict', reason: 'boom' });
    await h.driveUntil(async () => (await h.run(run.id)).status === 'failed');
    const failed = await h.run(run.id);
    expect(failed.error).toEqual({
      code: 'agent_failed',
      message: 'failed boom',
      nodeId: 'stop',
      pathKey: 'root/fail:stop',
      details: { mode: 'strict', nested: ['strict'], keep: 1 },
    });
    const step = await h.step(run.id, 'root/fail:stop');
    expect(step.input).toEqual({
      code: 'agent_failed',
      message: 'failed boom',
      details: { mode: 'strict', nested: ['strict'], keep: 1 },
    });

    const badDetails: WorkflowNode = {
      id: 'stop',
      type: 'fail',
      code: 'agent_failed',
      message: 'x',
      details: { mode: '{{ inputs.mode + 1 }}' },
    };
    const validation = validateWorkflowSpecWithActions(
      makeSpec({
        inputs: { type: 'object' },
        nodes: [startNode(), badDetails, endNode()],
        edges: [edge('start', 'stop'), edge('stop', 'end')],
      }),
    );
    expect(validation.valid).toBe(false);
    expect(
      validation.issues.some(
        (issue) => issue.code === 'template_expression_invalid' && issue.path.includes('details'),
      ),
    ).toBe(true);
  });

  test('notify node fails explicitly on unresolved actor targets and returns delivery ids', async () => {
    const h = createRuntimeHarness();
    h.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'tell',
            type: 'notify',
            title: 'Ping',
            text: 'Body',
            targets: [{ kind: 'actor', actorId: 'missing-actor' }],
          },
          endNode(),
        ],
        edges: [edge('start', 'tell'), edge('tell', 'end')],
      }),
    );
    const failedRun = await h.start(WORKFLOW_ID, {});
    await h.driveUntil(async () => (await h.run(failedRun.id)).status === 'failed');
    const failed = await h.run(failedRun.id);
    expect(failed.error).toMatchObject({
      code: 'notify_failed',
      nodeId: 'tell',
      pathKey: 'root/notify:tell',
      details: {
        unresolved: [
          {
            kind: 'actor',
            actorId: 'missing-actor',
            reason: 'actor_not_found',
            blocking: true,
          },
        ],
      },
    });
    expect(h.sinkCalls).toHaveLength(0);

    const ok = createRuntimeHarness();
    ok.registerWorkflow(
      WORKFLOW_ID,
      makeSpec({
        inputs: { type: 'object' },
        nodes: [
          startNode(),
          {
            id: 'tell',
            type: 'notify',
            title: 'Ping',
            text: 'Body',
            targets: [{ kind: 'initiator' }],
          },
          endNode(),
        ],
        edges: [edge('start', 'tell'), edge('tell', 'end')],
      }),
    );
    const okRun = await ok.start(WORKFLOW_ID, {});
    await ok.driveUntil(async () => (await ok.run(okRun.id)).status === 'completed');
    const step = await ok.step(okRun.id, 'root/notify:tell');
    const output = step.output as {
      delivered: number;
      failed: number;
      orgNotice: boolean;
      notificationIds: string[];
    };
    expect(output).toMatchObject({ delivered: 1, failed: 0, orgNotice: false });
    expect(output.notificationIds).toHaveLength(1);
    expect(typeof output.notificationIds[0]).toBe('string');
  });
});
