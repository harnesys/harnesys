import { describe, expect, test } from 'bun:test';
import { WorkflowRunSettledPayloadSchema } from './workflows-events.ts';
import { RespondWorkflowHumanTaskBodySchema, WorkflowHumanTaskSchema } from './workflows-human.ts';
import {
  ControlWorkflowRunBodySchema,
  CreateWorkflowAmendmentBodySchema,
  ListWorkflowRunsQuerySchema,
  RetryWorkflowRunBodySchema,
  RetryWorkflowStepBodySchema,
  SaveAmendmentAsVersionBodySchema,
  SaveAmendmentAsVersionResponseSchema,
  StartIssueWorkflowRunBodySchema,
  StartWorkflowRunBodySchema,
  WORKFLOW_ARTIFACTS_PATH_SEGMENT,
  WorkflowRunSseFrameSchema,
  workflowArtifactContentPath,
} from './workflows-run-api.ts';
import {
  WorkflowAmendmentSchema,
  WorkflowArtifactSchema,
  WorkflowAttemptSchema,
  WorkflowEventSchema,
  WorkflowRunSchema,
  WorkflowStepSchema,
} from './workflows-runs.ts';
import { WorkflowRunErrorSchema } from './workflows-status.ts';

const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const ORG_ID = '44444444-4444-4444-8444-444444444444';
const RUN_ID = '55555555-5555-4555-8555-555555555555';
const STEP_ID = '66666666-6666-4666-8666-666666666666';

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

describe('runs, steps, attempts, events and human tasks', () => {
  test('run and step schemas parse with defaults', () => {
    const run = WorkflowRunSchema.parse({
      id: RUN_ID,
      orgId: ORG_ID,
      definitionId: WORKFLOW_ID,
      versionId: VERSION_ID,
      origin: 'ui',
      status: 'queued',
      inputs: {},
      createdAt: '2026-01-01T00:00:00Z',
      startedAt: null,
      settledAt: null,
    });
    expect(run.outcome).toBeNull();
    expect(run.archivedAt).toBeNull();
    expect(run.usage.usd).toBe(0);
    expect(
      WorkflowRunSchema.parse({
        ...run,
        status: 'cancelled',
        archivedAt: '2026-01-02T00:00:00Z',
      }).archivedAt,
    ).toBe('2026-01-02T00:00:00Z');
    expect(ListWorkflowRunsQuerySchema.parse({}).includeArchived).toBeUndefined();
    expect(ListWorkflowRunsQuerySchema.parse({ includeArchived: 'true' }).includeArchived).toBe(
      'true',
    );
    expect(ListWorkflowRunsQuerySchema.safeParse({ includeArchived: 'yes' }).success).toBe(false);
    expect(WorkflowRunSchema.safeParse({ ...run, status: 'bogus' }).success).toBe(false);
    const step = WorkflowStepSchema.parse({
      id: STEP_ID,
      runId: RUN_ID,
      pathKey: 'root/agent:audit',
      nodeId: 'audit',
      nodeType: 'agent',
      status: 'queued',
      inputHash: 'abc',
      startedAt: null,
      settledAt: null,
    });
    expect(step.currentAttempt).toBe(0);
    expect(step.artifactRefs).toEqual([]);
    const attempt = WorkflowAttemptSchema.parse({
      id: STEP_ID,
      stepId: STEP_ID,
      attempt: 1,
      status: 'running',
      startedAt: '2026-01-01T00:00:00Z',
      settledAt: null,
    });
    expect(attempt.costUsd).toBe(0);
  });

  test('run error codes accept custom fail-node slugs and reject invalid codes', () => {
    expect(WorkflowRunErrorSchema.parse({ code: 'agent_failed', message: 'known' }).code).toBe(
      'agent_failed',
    );
    expect(WorkflowRunErrorSchema.parse({ code: 'lab-fail-node', message: 'custom' }).code).toBe(
      'lab-fail-node',
    );
    expect(WorkflowRunErrorSchema.safeParse({ code: 'lab_fail', message: 'bad' }).success).toBe(
      false,
    );
    expect(WorkflowRunErrorSchema.safeParse({ code: 'LAB-FAIL', message: 'bad' }).success).toBe(
      false,
    );
    const baseRun = {
      id: RUN_ID,
      orgId: ORG_ID,
      definitionId: WORKFLOW_ID,
      versionId: VERSION_ID,
      origin: 'ui',
      status: 'failed',
      inputs: {},
      createdAt: '2026-01-01T00:00:00Z',
      startedAt: '2026-01-01T00:00:01Z',
      settledAt: '2026-01-01T00:00:02Z',
    };
    const customRun = WorkflowRunSchema.parse({
      ...baseRun,
      errorCode: 'lab-fail-node',
      error: { code: 'lab-fail-node', message: 'custom' },
    });
    expect(customRun.errorCode).toBe('lab-fail-node');
    expect(customRun.error?.code).toBe('lab-fail-node');
    expect(WorkflowRunSchema.safeParse({ ...baseRun, errorCode: 'lab_fail' }).success).toBe(false);
    expect(
      WorkflowRunSettledPayloadSchema.parse({
        runId: RUN_ID,
        workflowId: WORKFLOW_ID,
        versionId: VERSION_ID,
        status: 'failed',
        outcome: 'failed',
        errorCode: 'lab-fail-node',
        settledAt: '2026-01-01T00:00:02Z',
      }).errorCode,
    ).toBe('lab-fail-node');
  });

  test('events, SSE frames, amendments and artifacts parse', () => {
    const event = WorkflowEventSchema.parse({
      id: RUN_ID,
      runId: RUN_ID,
      seq: 1,
      type: 'run.started',
      payload: { status: 'running' },
      createdAt: '2026-01-01T00:00:00Z',
    });
    expect(event.seq).toBe(1);
    expect(
      WorkflowRunSseFrameSchema.safeParse({
        kind: 'event',
        runId: RUN_ID,
        event,
      }).success,
    ).toBe(true);
    expect(
      WorkflowRunSseFrameSchema.safeParse({
        kind: 'settled',
        runId: RUN_ID,
        status: 'completed',
        outcome: 'completed',
      }).success,
    ).toBe(true);
    expect(
      WorkflowRunSseFrameSchema.safeParse({
        kind: 'resync',
        runId: RUN_ID,
        latestSeq: 12,
        reason: 'gap',
      }).success,
    ).toBe(true);
    expect(WorkflowRunSseFrameSchema.safeParse({ kind: 'unknown' }).success).toBe(false);
    expect(
      WorkflowAmendmentSchema.parse({
        id: STEP_ID,
        runId: RUN_ID,
        baseVersionId: VERSION_ID,
        derivedSpec: minimalSpec(),
        createdAt: '2026-01-01T00:00:00Z',
      }).patch,
    ).toEqual([]);
    expect(
      CreateWorkflowAmendmentBodySchema.safeParse({
        baseVersionId: VERSION_ID,
        derivedSpec: minimalSpec(),
      }).success,
    ).toBe(true);
    expect(
      WorkflowArtifactSchema.safeParse({
        id: STEP_ID,
        orgId: ORG_ID,
        runId: RUN_ID,
        storageRef: 'runs/1/out.json',
        bytes: 12,
        contentType: 'application/json',
        retention: '30d',
        createdAt: '2026-01-01T00:00:00Z',
      }).success,
    ).toBe(true);
  });

  test('start, control, retry and human responses validate', () => {
    expect(StartWorkflowRunBodySchema.safeParse({ workflowId: WORKFLOW_ID }).success).toBe(true);
    expect(
      StartWorkflowRunBodySchema.parse({ workflowId: WORKFLOW_ID, confirm: true }).confirm,
    ).toBe(true);
    expect(
      StartWorkflowRunBodySchema.parse({ workflowId: WORKFLOW_ID, confirm: false }).confirm,
    ).toBe(false);
    expect(
      StartWorkflowRunBodySchema.safeParse({ workflowId: WORKFLOW_ID, confirm: 'yes' }).success,
    ).toBe(false);
    const issueStart = StartIssueWorkflowRunBodySchema.parse({ workflowId: WORKFLOW_ID });
    expect(issueStart.comment).toBe('always');
    expect(issueStart.confirm).toBeUndefined();
    expect(
      StartIssueWorkflowRunBodySchema.safeParse({
        workflowId: WORKFLOW_ID,
        comment: 'sometimes',
      }).success,
    ).toBe(false);
    expect(
      StartIssueWorkflowRunBodySchema.safeParse({ workflowId: WORKFLOW_ID, confirm: 1 }).success,
    ).toBe(false);
    expect(ControlWorkflowRunBodySchema.safeParse({ action: 'pause' }).success).toBe(true);
    expect(ControlWorkflowRunBodySchema.safeParse({ action: 'explode' }).success).toBe(false);
    expect(RetryWorkflowRunBodySchema.safeParse({}).success).toBe(true);
    expect(RetryWorkflowStepBodySchema.safeParse({ restart: true }).success).toBe(true);
    const task = WorkflowHumanTaskSchema.parse({
      id: STEP_ID,
      orgId: ORG_ID,
      runId: RUN_ID,
      stepId: STEP_ID,
      kind: 'approval',
      payload: { title: 'Approve' },
      status: 'pending',
      createdAt: '2026-01-01T00:00:00Z',
    });
    expect(task.payload.allowAttachments).toBe(false);
    expect(
      RespondWorkflowHumanTaskBodySchema.safeParse({
        response: { kind: 'approval', decision: 'approved' },
      }).success,
    ).toBe(true);
    expect(
      RespondWorkflowHumanTaskBodySchema.safeParse({
        response: { kind: 'approval', decision: 'maybe' },
      }).success,
    ).toBe(false);
    expect(
      RespondWorkflowHumanTaskBodySchema.safeParse({
        response: { kind: 'form', values: { ok: true } },
      }).success,
    ).toBe(true);
    expect(
      RespondWorkflowHumanTaskBodySchema.safeParse({
        response: { kind: 'question', answer: 'yes' },
      }).success,
    ).toBe(true);
  });

  test('save amendment as version and artifact content path validate', () => {
    expect(SaveAmendmentAsVersionBodySchema.safeParse({}).success).toBe(true);
    expect(SaveAmendmentAsVersionBodySchema.parse({ changeNote: '  improved  ' }).changeNote).toBe(
      'improved',
    );
    expect(SaveAmendmentAsVersionBodySchema.safeParse({ changeNote: '' }).success).toBe(false);
    expect(
      SaveAmendmentAsVersionBodySchema.safeParse({ changeNote: 'x'.repeat(2001) }).success,
    ).toBe(false);
    expect(
      SaveAmendmentAsVersionResponseSchema.safeParse({
        versionId: VERSION_ID,
        versionNumber: 3,
      }).success,
    ).toBe(true);
    expect(SaveAmendmentAsVersionResponseSchema.safeParse({ versionId: VERSION_ID }).success).toBe(
      true,
    );
    expect(
      SaveAmendmentAsVersionResponseSchema.safeParse({ versionId: VERSION_ID, versionNumber: 0 })
        .success,
    ).toBe(false);
    expect(WORKFLOW_ARTIFACTS_PATH_SEGMENT).toBe('workflow-artifacts');
    expect(workflowArtifactContentPath('org/1', 'artifact?x=1')).toBe(
      '/api/orgs/org%2F1/workflow-artifacts/artifact%3Fx%3D1/content',
    );
    expect(workflowArtifactContentPath(ORG_ID, STEP_ID)).toBe(
      `/api/orgs/${ORG_ID}/workflow-artifacts/${STEP_ID}/content`,
    );
  });
});
