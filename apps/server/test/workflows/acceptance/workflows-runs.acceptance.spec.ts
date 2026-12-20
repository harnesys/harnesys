import { afterAll, describe, expect, test } from 'bun:test';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import { orgHeaders } from '../../harness/index.ts';
import {

  type ErrorBody,
  agentSpec,
  createPublishedWorkflow,
  createViewerSession,
  createWorkflow,
  expectError,
  freshOrg,
  humanSpec,
  inputSpec,
  jsonRequest,
  minimalSpec,
  parseSse,
  transformSpec,
  waitForRunStatus,
  startQaServer,
} from '../helpers.ts';

const server: TestServer = await startQaServer();
const ownerAuth: AuthSession = await server.login();
afterAll(async () => {
  await server.close();
});

describe('workflow runs HTTP acceptance', () => {
  test('lists runs, reports unknown run/task as 404 and validates start bodies', async () => {
    const org = await freshOrg(server, ownerAuth);
    const list = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      headers: org.headers,
    });
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ items: [] });

    const filtered = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs?status=completed&limit=10`,
      { headers: org.headers },
    );
    expect(filtered.status).toBe(200);

    const invalidQuery = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs?limit=0`, {
      headers: org.headers,
    });
    expectError(invalidQuery, 400, 'VALIDATION_ERROR');

    const missingRunId = crypto.randomUUID();
    for (const call of [
      { method: 'GET', path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}` },
      { method: 'POST', path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}/control`, body: { action: 'pause' } },
      { method: 'POST', path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}/retry`, body: {} },
      {
        method: 'POST',
        path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}/steps/root%2Ftransform%3Adouble/retry`,
        body: {},
      },
      { method: 'GET', path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}/amendments` },
      {
        method: 'POST',
        path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}/amendments`,
        body: {
          baseVersionId: crypto.randomUUID(),
          derivedSpec: minimalSpec('Missing run amendment'),
        },
      },
      { method: 'GET', path: `/orgs/${org.orgId}/workflow-runs/${missingRunId}/events?follow=false` },
    ]) {
      const result = await jsonRequest(server, call.path, {
        method: call.method,
        headers: org.headers,
        ...(call.body === undefined ? {} : { body: call.body }),
      });
      expectError(result, 404, 'ENTITY_NOT_FOUND');
    }

    const tasks = await jsonRequest(server, `/orgs/${org.orgId}/workflow-human-tasks`, {
      headers: org.headers,
    });
    expect(tasks.status).toBe(200);
    expect(tasks.body).toEqual({ items: [] });

    const missingTask = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks/${crypto.randomUUID()}/respond`,
      {
        method: 'POST',
        headers: org.headers,
        body: { response: { kind: 'approval', decision: 'approved' } },
      },
    );
    expectError(missingTask, 404, 'ENTITY_NOT_FOUND');

    const badBody = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: 'not-a-uuid', inputs: {} },
    });
    expectError(badBody, 400, 'VALIDATION_ERROR');

    const badControl = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs/${missingRunId}/control`,
      { method: 'POST', headers: org.headers, body: { action: 'explode' } },
    );
    // Body validation runs before the handler and returns 400.
    expectError(badControl, 400, 'VALIDATION_ERROR');

    const unknownWorkflow = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: crypto.randomUUID(), inputs: {} },
    });
    expect(unknownWorkflow.status).toBe(400);
    const unknownBody = unknownWorkflow.body as ErrorBody;
    expect(unknownBody.errorCode).toBe('VALIDATION_ERROR');
  });

  test('run/task permissions: viewer is read-only, anonymous 401, cross-org blocked', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Run RBAC',
      spec: minimalSpec('Run RBAC'),
    });
    const viewer = await createViewerSession(server, ownerAuth, org.orgId);

    const viewerList = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      headers: viewer.headers,
    });
    expect(viewerList.status).toBe(200);
    const viewerTasks = await jsonRequest(server, `/orgs/${org.orgId}/workflow-human-tasks`, {
      headers: viewer.headers,
    });
    expect(viewerTasks.status).toBe(200);

    const viewerStart = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: viewer.headers,
      body: { workflowId: workflow.definition.id, inputs: {} },
    });
    expectError(viewerStart, 403, 'FORBIDDEN');

    const missingRun = crypto.randomUUID();
    const viewerControl = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs/${missingRun}/control`,
      { method: 'POST', headers: viewer.headers, body: { action: 'stop' } },
    );
    expectError(viewerControl, 403, 'FORBIDDEN');

    const anonymous = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      headers: { 'x-org-id': org.orgId },
    });
    expect(anonymous.status).toBe(401);

    const otherOrg = await freshOrg(server, ownerAuth, 'Other runs org');
    const viewerInOtherOrg = orgHeaders(viewer.auth, otherOrg.orgId);
    const foreignList = await jsonRequest(server, `/orgs/${otherOrg.orgId}/workflow-runs`, {
      headers: viewerInOtherOrg,
    });
    expectError(foreignList, 403, 'FORBIDDEN');

    // Mismatched X-Org-Id header is rejected by the org guard before org scoping.
    const mismatchedGet = await jsonRequest(
      server,
      `/orgs/${otherOrg.orgId}/workflow-runs/${missingRun}`,
      { headers: org.headers },
    );
    expectError(mismatchedGet, 403, 'FORBIDDEN');
    // With a matching org header the foreign org sees no runs from this org.
    const foreignGet = await jsonRequest(
      server,
      `/orgs/${otherOrg.orgId}/workflow-runs/${missingRun}`,
      { headers: otherOrg.headers },
    );
    expectError(foreignGet, 404, 'ENTITY_NOT_FOUND');
  });

  test('S7/S1: start workflow with typed arguments, poll status, stream SSE, dedupe idempotency key', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Echo input',
      spec: inputSpec('Echo input'),
    });
    const runStart = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: {
        workflowId: workflow.definition.id,
        inputs: { name: 'QA run' },
        origin: 'api',
        idempotencyKey: 'qa-s7-idem-1',
      },
    });
    expect(runStart.status).toBe(201);
    const run = (runStart.body as { run: { id: string; status: string; versionId: string } }).run;
    expect(run.id).toMatch(/^[0-9a-f-]+$/);
    expect(['completed', 'running', 'queued']).toContain(run.status);

    const duplicate = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: {
        workflowId: workflow.definition.id,
        inputs: { name: 'Different input' },
        origin: 'api',
        idempotencyKey: 'qa-s7-idem-1',
      },
    });
    expect(duplicate.status).toBe(201);
    expect((duplicate.body as { run: { id: string } }).run.id).toBe(run.id);

    const detail = await waitForRunStatus(
      server,
      org.headers,
      org.orgId,
      run.id,
      ['completed'],
    );
    expect(detail.run.status).toBe('completed');
    expect(detail.run.outputs).toEqual({ echo: 'QA run' });
    expect(detail.steps.length).toBeGreaterThan(0);

    const sse = await server.request(
      `/orgs/${org.orgId}/workflow-runs/${run.id}/events?fromSeq=0&follow=false`,
      { headers: org.headers },
    );
    expect(sse.status).toBe(200);
    expect(sse.headers.get('content-type') ?? '').toContain('text/event-stream');
    const frames = parseSse(await sse.text())
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as { kind: string; event?: { seq: number; type: string }; status?: string; outcome?: string });
    expect(frames[0]?.kind).toBe('snapshot');
    const events = frames.filter((frame) => frame.kind === 'event');
    const seqs = events.map((frame) => frame.event?.seq ?? 0);
    expect(seqs).toEqual([...seqs].sort((left, right) => left - right));
    expect(seqs[0]).toBe(1);
    expect(events.some((frame) => frame.event?.type === 'run.settled')).toBe(true);
    expect(frames.at(-1)).toMatchObject({
      kind: 'settled',
      status: 'completed',
      outcome: 'completed',
    });

    const invalidInputs = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: {} },
    });
    const inputError = expectError(invalidInputs, 400, 'VALIDATION_ERROR');
    expect(inputError.details?.code).toBe('validation_error');

    const invalidType = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: { name: 42 } },
    });
    expectError(invalidType, 400, 'VALIDATION_ERROR');
  }, 30_000);

  test('run transform/agent and reject unknown workflow id with typed error', async () => {
    const org = await freshOrg(server, ownerAuth);
    const transform = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Double',
      spec: transformSpec('Double'),
    });
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: transform.definition.id, inputs: { count: 21 } },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    const detail = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed']);
    expect(detail.run.outputs).toEqual({ doubled: 42 });

    const agent = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Agent run',
      spec: agentSpec('Agent run'),
    });
    const missing = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: crypto.randomUUID(), inputs: {} },
    });
    const missingError = expectError(missing, 400, 'VALIDATION_ERROR');
    expect(
      missingError.details?.code === 'workflow_not_found' ||
        /not found|no published version/i.test(missingError.message),
    ).toBe(true);

    // Draft-only workflows cannot be run until published.
    const draft = await createWorkflow(server, org.headers, org.orgId, {
      name: 'Draft run',
      spec: minimalSpec('Draft run'),
    });
    const draftStart = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: draft.definition.id, inputs: {} },
    });
    expectError(draftStart, 400, 'VALIDATION_ERROR');
    expect(agent.definition.activeVersionId).not.toBeNull();
  }, 30_000);
});

describe('workflow runs durability, human and issue acceptance', () => {
  test(
    'S9/S1: human step pauses run, appears in human tasks, responds and settles run',
    async () => {
      const org = await freshOrg(server, ownerAuth);
      const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
        name: 'Human gate',
        spec: humanSpec('Human gate'),
      });
      const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
        method: 'POST',
        headers: org.headers,
        body: { workflowId: workflow.definition.id, inputs: {}, origin: 'ui' },
      });
      expect(started.status).toBe(201);
      const run = (started.body as { run: { id: string; versionId: string } }).run;
      const waiting = await waitForRunStatus(server, org.headers, org.orgId, run.id, [
        'waiting',
      ]);
      expect(waiting.steps.some((step) => step.status === 'waiting')).toBe(true);

      const tasks = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-human-tasks?status=pending&runId=${run.id}`,
        { headers: org.headers },
      );
      expect(tasks.status).toBe(200);
      const items = (tasks.body as { items: Array<Record<string, unknown>> }).items;
      expect(items).toHaveLength(1);
      const task = items[0] as { id: string; kind: string; status: string; payload: { title: string } };
      expect(task.kind).toBe('approval');
      expect(task.status).toBe('pending');
      expect(task.payload.title).toBe('Approve QA change');

      const mismatch = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-human-tasks/${task.id}/respond`,
        {
          method: 'POST',
          headers: org.headers,
          body: { response: { kind: 'question', answer: 'yes' } },
        },
      );
      expectError(mismatch, 400, 'VALIDATION_ERROR');

      const responded = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-human-tasks/${task.id}/respond`,
        {
          method: 'POST',
          headers: org.headers,
          body: {
            response: { kind: 'approval', decision: 'approved', note: 'looks good' },
            idempotencyKey: 'qa-human-1',
          },
        },
      );
      expect(responded.status).toBe(200);
      expect((responded.body as { task: { status: string } }).task.status).toBe('answered');

      const completed = await waitForRunStatus(server, org.headers, org.orgId, run.id, [
        'completed',
      ]);
      expect(completed.run.status).toBe('completed');

      const inbox = await jsonRequest(server, `/orgs/${org.orgId}/inbox`, {
        headers: org.headers,
      });
      expect(inbox.status).toBe(200);
      expect(JSON.stringify(inbox.body)).toContain(run.id);
    },
    30_000,
  );

  test(
    'control pause/resume/stop and amendment lock future-only edits on a waiting run',
    async () => {
      const org = await freshOrg(server, ownerAuth);
      const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
        name: 'Amendable',
        spec: {
          schemaVersion: 1,
          meta: { name: 'Amendable' },
          inputs: { type: 'object' },
          outputs: {},
          phases: [],
          graph: {
            nodes: [
              { id: 'start', type: 'start' },
              {
                id: 'approve',
                type: 'human',
                kind: 'approval',
                title: 'Approve change',
                allowAttachments: false,
                onTimeout: 'fail',
              },
              { id: 'compute', type: 'transform', code: 'return { value: 1 };' },
              { id: 'end', type: 'end', output: { value: '{{ steps.compute.output.value }}' } },
            ],
            edges: [
              { id: 'e1', from: 'start', fromHandle: 'out', to: 'approve' },
              { id: 'e2', from: 'approve', fromHandle: 'out', to: 'compute' },
              { id: 'e3', from: 'compute', fromHandle: 'out', to: 'end' },
            ],
          },
        },
      });
      const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
        method: 'POST',
        headers: org.headers,
        body: { workflowId: workflow.definition.id, inputs: {} },
      });
      expect(started.status).toBe(201);
      const run = (started.body as { run: { id: string; versionId: string } }).run;
      await waitForRunStatus(server, org.headers, org.orgId, run.id, ['waiting']);

      const paused = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/control`,
        {
          method: 'POST',
          headers: org.headers,
          body: { action: 'pause', reason: 'QA pause' },
        },
      );
      expect(paused.status).toBe(200);
      expect((paused.body as { run: { status: string } }).run.status).toBe('paused');
      const resumed = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/control`,
        {
          method: 'POST',
          headers: org.headers,
          body: { action: 'resume', reason: 'QA resume' },
        },
      );
      expect(resumed.status).toBe(200);
      expect((resumed.body as { run: { status: string } }).run.status).toBe('queued');

      const version = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflows/${workflow.definition.id}/versions/${run.versionId}`,
        { headers: org.headers },
      );
      expect(version.status).toBe(200);
      const baseSpec = (version.body as { version: { spec: Record<string, unknown> } }).version
        .spec;
      const nodes = (baseSpec.graph as { nodes: Array<Record<string, unknown>> }).nodes;
      const approveIndex = nodes.findIndex((node) => node.id === 'approve');
      const computeIndex = nodes.findIndex((node) => node.id === 'compute');

      const lockedDerived = structuredClone(baseSpec);
      const lockedNodes = (lockedDerived.graph as { nodes: Array<Record<string, unknown>> }).nodes;
      const lockedApprove = lockedNodes[approveIndex];
      if (lockedApprove !== undefined) {
        lockedApprove.title = 'Changed locked title';
      }
      const locked = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/amendments`,
        {
          method: 'POST',
          headers: org.headers,
          body: {
            baseVersionId: run.versionId,
            derivedSpec: lockedDerived,
            patch: [
              { op: 'replace', path: `/graph/nodes/${approveIndex}/title`, value: 'Changed locked title' },
            ],
            reason: 'should be rejected',
          },
        },
      );
      const lockedError = expectError(locked, 400, 'VALIDATION_ERROR');
      expect(JSON.stringify(lockedError.details)).toContain('locked');

      const derived = structuredClone(baseSpec);
      const derivedNodes = (derived.graph as { nodes: Array<Record<string, unknown>> }).nodes;
      const compute = derivedNodes[computeIndex];
      if (compute !== undefined) {
        compute.code = 'return { value: 99 };';
      }
      const amendment = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/amendments`,
        {
          method: 'POST',
          headers: org.headers,
          body: {
            baseVersionId: run.versionId,
            derivedSpec: derived,
            patch: [
              { op: 'replace', path: `/graph/nodes/${computeIndex}/code`, value: 'return { value: 99 };' },
            ],
            reason: 'change future step',
          },
        },
      );
      expect(amendment.status).toBe(201);
      const listed = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/amendments`,
        { headers: org.headers },
      );
      expect(listed.status).toBe(200);
      expect((listed.body as { items: unknown[] }).items).toHaveLength(1);

      const stopped = await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/control`,
        { method: 'POST', headers: org.headers, body: { action: 'stop', reason: 'QA stop' } },
      );
      expect(stopped.status).toBe(200);
      expect((stopped.body as { run: { status: string } }).run.status).toBe('cancelled');
      const settled = await waitForRunStatus(server, org.headers, org.orgId, run.id, [
        'cancelled',
        'completed',
      ]);
      expect(settled.run.status).toBe('cancelled');
    },
    30_000,
  );

  test(
    'S10: issue card starts workflow run with issue snapshot and exposes workflowRuns on issue_get',
    async () => {
      const org = await freshOrg(server, ownerAuth);
      const boardResponse = await jsonRequest(server, `/orgs/${org.orgId}/boards`, {
        method: 'POST',
        headers: org.headers,
        body: { name: 'QA Board', template: 'dev' },
      });
      expect(boardResponse.status).toBe(201);
      const board = (
        boardResponse.body as {
          board: { id: string; statuses: Array<{ key: string; isEntry?: boolean }> };
        }
      ).board;
      const statusKey = board.statuses.find((status) => status.isEntry)?.key ?? 'backlog';
      const issueResponse = await jsonRequest(server, `/orgs/${org.orgId}/issues`, {
        method: 'POST',
        headers: org.headers,
        body: { boardId: board.id, title: 'S10 card', statusKey },
      });
      expect(issueResponse.status).toBe(201);
      const issue = (issueResponse.body as { issue: { id: string } }).issue;
      const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
        name: 'Issue run',
        spec: minimalSpec('Issue run'),
      });
      const started = await jsonRequest(
        server,
        `/orgs/${org.orgId}/issues/${issue.id}/workflow-runs`,
        {
          method: 'POST',
          headers: org.headers,
          body: { workflowId: workflow.definition.id, inputs: {}, comment: 'always' },
        },
      );
      expect(started.status).toBe(201);
      const run = (
        started.body as {
          run: { id: string; origin: string; originRef?: { issueId?: string } };
        }
      ).run;
      expect(run.origin).toBe('issue');
      expect(run.originRef?.issueId).toBe(issue.id);
      await waitForRunStatus(server, org.headers, org.orgId, run.id, ['completed']);
      const issueGet = await jsonRequest(server, `/orgs/${org.orgId}/issues/${issue.id}`, {
        headers: org.headers,
      });
      expect(issueGet.status).toBe(200);
      const workflowRuns = (
        issueGet.body as {
          workflowRuns?: Array<{ runId: string; status: string; phase: string }>;
        }
      ).workflowRuns;
      expect(workflowRuns?.some((entry) => entry.runId === run.id)).toBe(true);
    },
    30_000,
  );
});

describe('workflow runs SSE reconnect, amendments and version pinning acceptance', () => {
  test('S7: pinned version run uses immutable v1 while active version publishes v2', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Versioned transform',
      spec: transformSpec('Versioned transform'),
    });
    const v1 = workflow.version;
    expect(v1.versionNumber).toBe(1);

    const updated = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflows/${workflow.definition.id}`,
      {
        method: 'PATCH',
        headers: org.headers,
        body: { spec: transformSpec('Versioned transform', 'return { doubled: inputs.count * 3 };') },
      },
    );
    expect(updated.status).toBe(200);
    const publishedV2 = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflows/${workflow.definition.id}/publish`,
      { method: 'POST', headers: org.headers, body: { changeNote: 'double x3' } },
    );
    expect(publishedV2.status).toBe(200);
    const v2 = (publishedV2.body as { version: { id: string; versionNumber: number } }).version;
    expect(v2.versionNumber).toBe(2);

    const pinned = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, versionId: v1.id, inputs: { count: 5 } },
    });
    expect(pinned.status).toBe(201);
    const pinnedRun = (pinned.body as { run: { id: string; versionId: string; versionNumber: number } }).run;
    expect(pinnedRun.versionId).toBe(v1.id);
    expect(pinnedRun.versionNumber).toBe(1);
    const pinnedDone = await waitForRunStatus(
      server,
      org.headers,
      org.orgId,
      pinnedRun.id,
      ['completed'],
    );
    expect(pinnedDone.run.outputs).toEqual({ doubled: 10 });

    const active = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: { count: 5 } },
    });
    expect(active.status).toBe(201);
    const activeRun = (active.body as { run: { id: string; versionId: string; versionNumber: number } }).run;
    expect(activeRun.versionId).toBe(v2.id);
    expect(activeRun.versionNumber).toBe(2);
    const activeDone = await waitForRunStatus(
      server,
      org.headers,
      org.orgId,
      activeRun.id,
      ['completed'],
    );
    expect(activeDone.run.outputs).toEqual({ doubled: 15 });

    // A pin to a draft/unknown version is rejected with validation details.
    const unknownVersion = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: {
        workflowId: workflow.definition.id,
        versionId: crypto.randomUUID(),
        inputs: { count: 1 },
      },
    });
    expectError(unknownVersion, 400, 'VALIDATION_ERROR');
  }, 30_000);

  test('S9: live follow SSE streams human wait/respond events and reconnect cursor/resync are gap-free', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'SSE live human',
      spec: humanSpec('SSE live human'),
    });
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: {}, origin: 'ui' },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    await waitForRunStatus(server, org.headers, org.orgId, runId, ['waiting']);

    const followResponse = await server.request(
      `/orgs/${org.orgId}/workflow-runs/${runId}/events?fromSeq=0`,
      { headers: org.headers },
    );
    expect(followResponse.status).toBe(200);
    expect(followResponse.headers.get('content-type') ?? '').toContain('text/event-stream');

    const tasks = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks?status=pending&runId=${runId}`,
      { headers: org.headers },
    );
    const task = (tasks.body as { items: Array<{ id: string }> }).items[0];
    expect(task?.id).toBeString();
    const responded = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks/${task?.id}/respond`,
      {
        method: 'POST',
        headers: org.headers,
        body: { response: { kind: 'approval', decision: 'approved' } },
      },
    );
    expect(responded.status).toBe(200);
    await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed']);

    const followText = await Promise.race([
      followResponse.text(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('follow SSE did not close after run settled')), 10_000),
      ),
    ]);
    const frames = parseSse(followText)
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as {
        kind: string;
        event?: { seq: number; type: string };
        status?: string;
        reason?: string;
      });
    expect(frames[0]?.kind).toBe('snapshot');
    const events = frames.filter((frame) => frame.kind === 'event');
    const seqs = events.map((frame) => frame.event?.seq ?? 0);
    expect(seqs[0]).toBe(1);
    expect(seqs).toEqual([...seqs].sort((left, right) => left - right));
    expect(new Set(seqs).size).toBe(seqs.length);
    const types = events.map((frame) => frame.event?.type);
    expect(types).toContain('human.requested');
    expect(types).toContain('human.responded');
    expect(types).toContain('run.settled');
    expect(frames.at(-1)).toMatchObject({ kind: 'settled', status: 'completed' });

    // Reconnect from Last-Event-ID resumes strictly after the cursor without duplicates or gaps.
    const cursor = seqs[Math.floor(seqs.length / 2)] as number;
    const reconnect = await server.request(
      `/orgs/${org.orgId}/workflow-runs/${runId}/events?follow=false`,
      { headers: { ...org.headers, 'Last-Event-ID': String(cursor) } },
    );
    expect(reconnect.status).toBe(200);
    const reconnectFrames = parseSse(await reconnect.text())
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as { kind: string; event?: { seq: number; type: string }; status?: string });
    expect(reconnectFrames[0]?.kind).toBe('snapshot');
    const reconnectSeqs = reconnectFrames
      .filter((frame) => frame.kind === 'event')
      .map((frame) => frame.event?.seq ?? 0);
    expect(reconnectSeqs.every((seq) => seq > cursor)).toBe(true);
    expect(reconnectSeqs).toEqual(seqs.filter((seq) => seq > cursor));
    expect(reconnectFrames.at(-1)).toMatchObject({ kind: 'settled', status: 'completed' });

    // A cursor ahead of the journal triggers an explicit resync frame.
    const ahead = await server.request(
      `/orgs/${org.orgId}/workflow-runs/${runId}/events?fromSeq=${seqs.at(-1) as number + 50}&follow=false`,
      { headers: org.headers },
    );
    expect(ahead.status).toBe(200);
    const aheadFrames = parseSse(await ahead.text())
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as { kind: string; reason?: string; status?: string });
    expect(aheadFrames.some((frame) => frame.kind === 'resync' && frame.reason === 'ahead')).toBe(true);
    expect(aheadFrames.at(-1)).toMatchObject({ kind: 'settled', status: 'completed' });
  }, 40_000);

  test('amendment to a future step is applied on human resume', async () => {
    const org = await freshOrg(server, ownerAuth);
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Amended on resume',
      spec: {
        schemaVersion: 1,
        meta: { name: 'Amended on resume' },
        inputs: { type: 'object' },
        outputs: {
          type: 'object',
          properties: { value: { type: 'integer' } },
          required: ['value'],
          additionalProperties: false,
        },
        phases: [],
        graph: {
          nodes: [
            { id: 'start', type: 'start' },
            {
              id: 'approve',
              type: 'human',
              kind: 'approval',
              title: 'Approve before compute',
              allowAttachments: false,
              onTimeout: 'fail',
            },
            { id: 'compute', type: 'transform', code: 'return { value: 1 };' },
            { id: 'end', type: 'end', output: { value: '{{ steps.compute.output.value }}' } },
          ],
          edges: [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'approve' },
            { id: 'e2', from: 'approve', fromHandle: 'out', to: 'compute' },
            { id: 'e3', from: 'compute', fromHandle: 'out', to: 'end' },
          ],
        },
      },
    });
    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: {} },
    });
    expect(started.status).toBe(201);
    const run = (started.body as { run: { id: string; versionId: string } }).run;
    await waitForRunStatus(server, org.headers, org.orgId, run.id, ['waiting']);

    const version = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflows/${workflow.definition.id}/versions/${run.versionId}`,
      { headers: org.headers },
    );
    const baseSpec = (version.body as { version: { spec: Record<string, unknown> } }).version.spec;
    const derived = structuredClone(baseSpec);
    const nodes = (derived.graph as { nodes: Array<Record<string, unknown>> }).nodes;
    const computeIndex = nodes.findIndex((node) => node.id === 'compute');
    const compute = nodes[computeIndex];
    if (compute === undefined) {
      throw new Error('compute node missing');
    }
    compute.code = 'return { value: 99 };';
    const amendment = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs/${run.id}/amendments`,
      {
        method: 'POST',
        headers: org.headers,
        body: {
          baseVersionId: run.versionId,
          derivedSpec: derived,
          patch: [{ op: 'replace', path: `/graph/nodes/${computeIndex}/code`, value: 'return { value: 99 };' }],
          reason: 'update future compute before it runs',
        },
      },
    );
    expect(amendment.status).toBe(201);

    const tasks = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks?status=pending&runId=${run.id}`,
      { headers: org.headers },
    );
    const task = (tasks.body as { items: Array<{ id: string }> }).items[0];
    const responded = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks/${task?.id as string}/respond`,
      {
        method: 'POST',
        headers: org.headers,
        body: { response: { kind: 'approval', decision: 'approved' } },
      },
    );
    expect(responded.status).toBe(200);
    const completed = await waitForRunStatus(server, org.headers, org.orgId, run.id, ['completed']);
    expect(completed.run.outputs).toEqual({ value: 99 });
    expect(completed.run.currentAmendmentId).toBeString();
    const computeStep = completed.steps.find((step) => step.nodeId === 'compute');
    expect(computeStep?.output).toEqual({ value: 99 });
  }, 30_000);
});
