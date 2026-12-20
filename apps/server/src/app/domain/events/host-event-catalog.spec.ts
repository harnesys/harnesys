import { describe, expect, test } from 'bun:test';
import {
  WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
  WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
  WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
  WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
} from '@harnesys/contracts';
import { HOST_EVENT_CATALOG, hostEventDefinition } from './host-event-catalog.ts';

const RUN_ID = '11111111-1111-4111-8111-111111111111';
const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const TASK_ID = '44444444-4444-4444-8444-444444444444';
const STEP_ID = '55555555-5555-4555-8555-555555555555';

function definitionOf(name: string) {
  const definition = hostEventDefinition(name);
  if (definition === undefined) {
    throw new Error(`missing host event ${name}`);
  }
  return definition;
}

describe('host event catalog workflow events', () => {
  test('registers all workflow platform events in the host-owned namespace', () => {
    const names = HOST_EVENT_CATALOG.map((entry) => entry.name);
    for (const name of [
      WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
      WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
      WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
      WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
    ]) {
      expect(names).toContain(name);
      expect(name.startsWith('platform:workflows:')).toBe(true);
    }
  });

  test('run-started accepts the contract payload and rejects invalid origins', () => {
    const definition = definitionOf(WORKFLOW_PLATFORM_EVENT_RUN_STARTED);
    expect(definition.dedup).toEqual({ fields: ['runId'] });
    expect(
      definition.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        workflowName: 'Nightly audit',
        origin: 'schedule',
        startedAt: '2026-12-20T00:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      definition.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        origin: 'not-an-origin',
        startedAt: '2026-12-20T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  test('run-settled accepts terminal outcomes and optional verdict', () => {
    const definition = definitionOf(WORKFLOW_PLATFORM_EVENT_RUN_SETTLED);
    expect(definition.dedup).toEqual({ fields: ['runId'] });
    expect(
      definition.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        status: 'completed',
        outcome: 'completed',
        verdict: 'pass',
        settledAt: '2026-12-20T00:05:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      definition.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        status: 'running',
        outcome: 'completed',
        settledAt: '2026-12-20T00:05:00.000Z',
      }).success,
    ).toBe(false);
  });

  test('human-requested and human-responded parse contract payloads', () => {
    const requested = definitionOf(WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED);
    const responded = definitionOf(WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED);
    expect(requested.dedup).toEqual({ fields: ['taskId'] });
    expect(responded.dedup).toEqual({ fields: ['taskId'] });
    expect(
      requested.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        taskId: TASK_ID,
        stepId: STEP_ID,
        pathKey: 'root/agent:publish',
        kind: 'approval',
        deadlineAt: null,
        createdAt: '2026-12-20T00:01:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      responded.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        taskId: TASK_ID,
        kind: 'approval',
        actorId: 'user-1',
        answeredAt: '2026-12-20T00:02:00.000Z',
      }).success,
    ).toBe(true);
    expect(
      responded.payload.safeParse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        taskId: TASK_ID,
        kind: 'unknown',
        answeredAt: '2026-12-20T00:02:00.000Z',
      }).success,
    ).toBe(false);
  });
});
