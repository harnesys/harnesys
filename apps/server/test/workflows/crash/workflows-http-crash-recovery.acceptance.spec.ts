import { afterAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  createPublishedWorkflow,
  expectError,
  freshOrg,
  humanSpec,
  jsonRequest,
  parseSse,
  startQaServer,
  waitForRunStatus,
} from '../helpers.ts';
import { WorkflowRunRepositoryPort } from '../../../src/app/domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowStepRepositoryPort } from '../../../src/app/domain/workflow/run/workflow-step-repository.port.ts';

const servers: TestServer[] = [];
const homes: string[] = [];

afterAll(async () => {
  for (const server of servers) {
    await server.close().catch(() => undefined);
  }
  for (const home of homes) {
    rmSync(home, { recursive: true, force: true });
  }
});

async function boot(home?: string): Promise<TestServer> {
  const server = await startQaServer(home === undefined ? { keepHome: true } : { home });
  servers.push(server);
  if (home === undefined) {
    homes.push(server.home);
  }
  return server;
}

async function close(server: TestServer): Promise<void> {
  await server.close();
  const index = servers.indexOf(server);
  if (index >= 0) {
    servers.splice(index, 1);
  }
}

describe('HTTP/SQLite crash recovery, indeterminate effect retry and durable human wait', () => {
  test('restart marks crashed effect attempt indeterminate, requires idempotencyKey to retry and keeps completed steps', async () => {
    let server = await boot();
    let auth: AuthSession = await server.login();
    const org = await freshOrg(server, auth, 'Crash recovery HTTP');
    const workflow = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Crash recovery effect',
      spec: {
        schemaVersion: 1,
        meta: { name: 'Crash recovery effect' },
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
            { id: 'compute', type: 'transform', code: 'return { value: 21 };' },
            {
              id: 'effect',
              type: 'script',
              command: 'printf \'{"echoed":"ok"}\'',
              shell: 'bash',
              timeoutS: 20,
            },
            { id: 'end', type: 'end', output: { value: '{{ steps.compute.output.value }}' } },
          ],
          edges: [
            { id: 'e1', from: 'start', fromHandle: 'out', to: 'compute' },
            { id: 'e2', from: 'compute', fromHandle: 'out', to: 'effect' },
            { id: 'e3', from: 'effect', fromHandle: 'out', to: 'end' },
          ],
        },
      },
    });

    const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: workflow.definition.id, inputs: {}, confirm: true },
    });
    expect(started.status).toBe(201);
    const runId = (started.body as { run: { id: string } }).run.id;
    const completed = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed']);
    expect(completed.run.outputs).toEqual({ value: 21 });

    // Crash injection: persist the state an in-flight effect step would have when the process dies.
    const runs = await server.app.container.resolve<WorkflowRunRepositoryPort>(WorkflowRunRepositoryPort);
    const steps = await server.app.container.resolve<WorkflowStepRepositoryPort>(WorkflowStepRepositoryPort);
    const effectStep = await steps.find(runId, 'root/script:effect', org.orgId);
    expect(effectStep).toBeDefined();
    const effectAttempts = await steps.listAttempts(effectStep?.id as string, org.orgId);
    expect(effectAttempts).toHaveLength(1);
    await steps.update(
      runId,
      'root/script:effect',
      { status: 'running', output: null, error: null, settledAt: null },
      org.orgId,
    );
    await steps.updateAttempt(
      effectStep?.id as string,
      effectAttempts[0]?.attempt as number,
      { status: 'running', error: null, settledAt: null, durationMs: null },
      org.orgId,
    );
    const crashed = await runs.update(org.orgId, runId, {
      status: 'running',
      outcome: null,
      stopReason: null,
      errorCode: null,
      error: null,
      waitingReason: null,
      outputs: null,
      settledAt: null,
    });
    expect(crashed?.status).toBe('running');

    const home = server.home;
    await close(server);
    server = await boot(home);
    auth = await server.login();
    org.headers = { ...auth.headers, 'x-org-id': org.orgId };

    const recovered = await waitForRunStatus(server, org.headers, org.orgId, runId, ['failed'], 20_000);
    expect(recovered.run.status).toBe('failed');
    expect(recovered.run.errorCode).toBe('indeterminate');
    expect(recovered.run.outcome).toBe('failed');
    const computeStep = recovered.steps.find((step) => step.pathKey === 'root/transform:compute');
    const effectAfterCrash = recovered.steps.find((step) => step.pathKey === 'root/script:effect');
    expect(computeStep?.status).toBe('ok');
    expect(effectAfterCrash?.status).toBe('indeterminate');
    expect(effectAfterCrash?.error).toMatchObject({ code: 'indeterminate' });

    const eventsResponse = await server.request(
      `/orgs/${org.orgId}/workflow-runs/${runId}/events?fromSeq=0&follow=false`,
      { headers: org.headers },
    );
    expect(eventsResponse.status).toBe(200);
    const recoveredEvents = parseSse(await eventsResponse.text())
      .filter((frame) => frame.event === 'workflow-run')
      .map((frame) => frame.data as { kind: string; event?: { type: string } })
      .filter((frame) => frame.kind === 'event')
      .map((frame) => frame.event?.type);
    expect(recoveredEvents).toContain('run.recovered');
    expect(recoveredEvents).toContain('step.indeterminate');
    expect(recoveredEvents).toContain('run.settled');

    // Retrying an indeterminate effect without idempotencyKey is rejected (400 validation).
    const noKey = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs/${runId}/steps/${encodeURIComponent('root/script:effect')}/retry`,
      { method: 'POST', headers: org.headers, body: {} },
    );
    expectError(noKey, 400, 'VALIDATION_ERROR');
    expect(noKey.text.toLowerCase()).toContain('idempotencykey');

    const retried = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-runs/${runId}/steps/${encodeURIComponent('root/script:effect')}/retry`,
      {
        method: 'POST',
        headers: org.headers,
        body: { idempotencyKey: 'crash-retry-qa-1', reason: 'explicit retry after crash' },
      },
    );
    expect(retried.status).toBe(200);
    const finished = await waitForRunStatus(server, org.headers, org.orgId, runId, ['completed'], 20_000);
    expect(finished.run.outputs).toEqual({ value: 21 });
    const computeFinal = finished.steps.find((step) => step.pathKey === 'root/transform:compute');
    const effectFinal = finished.steps.find((step) => step.pathKey === 'root/script:effect');
    expect(computeFinal?.status).toBe('ok');
    expect((computeFinal?.attempts as unknown[]).length).toBe(1);
    expect(effectFinal?.status).toBe('ok');
    expect(effectFinal?.currentAttempt).toBe(2);
    expect((effectFinal?.attempts as unknown[]).length).toBe(2);

    // Durable human task survives another restart and can be answered after boot.
    const human = await createPublishedWorkflow(server, org.headers, org.orgId, {
      name: 'Restart human gate',
      spec: humanSpec('Restart human gate'),
    });
    const humanStart = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
      method: 'POST',
      headers: org.headers,
      body: { workflowId: human.definition.id, inputs: {}, origin: 'ui' },
    });
    expect(humanStart.status).toBe(201);
    const humanRunId = (humanStart.body as { run: { id: string } }).run.id;
    await waitForRunStatus(server, org.headers, org.orgId, humanRunId, ['waiting']);
    const before = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks?status=pending&runId=${humanRunId}`,
      { headers: org.headers },
    );
    const beforeItems = (before.body as { items: Array<{ id: string; status: string }> }).items;
    expect(beforeItems).toHaveLength(1);
    const taskId = beforeItems[0]?.id as string;

    await close(server);
    server = await boot(home);
    auth = await server.login();
    org.headers = { ...auth.headers, 'x-org-id': org.orgId };

    const stillWaiting = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs/${humanRunId}`, {
      headers: org.headers,
    });
    expect(stillWaiting.status).toBe(200);
    expect((stillWaiting.body as { run: { status: string } }).run.status).toBe('waiting');
    const after = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks?status=pending&runId=${humanRunId}`,
      { headers: org.headers },
    );
    const afterItems = (after.body as { items: Array<{ id: string }> }).items;
    expect(afterItems.map((item) => item.id)).toEqual([taskId]);

    const responded = await jsonRequest(
      server,
      `/orgs/${org.orgId}/workflow-human-tasks/${taskId}/respond`,
      {
        method: 'POST',
        headers: org.headers,
        body: { response: { kind: 'approval', decision: 'approved' } },
      },
    );
    expect(responded.status).toBe(200);
    const humanDone = await waitForRunStatus(server, org.headers, org.orgId, humanRunId, ['completed'], 20_000);
    expect(humanDone.run.status).toBe('completed');

    await close(server);
  }, 60_000);
});
