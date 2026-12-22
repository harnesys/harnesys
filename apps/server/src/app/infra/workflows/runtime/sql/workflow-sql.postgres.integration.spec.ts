import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type {
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { emptyRunUsage } from '../../../../domain/workflow/run/workflow-run.ts';
import type { PersistenceHarness } from '../../../persistence/org-persistence.fixture.ts';
import {
  DATABASE_URL,
  postgresHarness,
  RUN_POSTGRES,
} from '../../../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../../persistence/transaction/org-transaction.store.ts';
import {
  createWorkflowRuntimeSqlRepos,
  TestOrgMachineStore,
  TestRuntimeActors,
  type WorkflowRuntimeSqlRepos,
} from './workflow-runtime.sql.test-fixtures.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const NOW = '2026-01-02T03:04:05.000Z';

describePostgres(
  `workflow runtime SQL repositories on Postgres (${DATABASE_URL ? 'configured' : 'skipped'})`,
  () => {
    const orgId = crypto.randomUUID();
    let harness: PersistenceHarness;
    let repos: WorkflowRuntimeSqlRepos;
    const actors = new TestRuntimeActors();
    const orgs = new TestOrgMachineStore([orgId]);

    beforeAll(async () => {
      harness = postgresHarness();
      await harness.provider.openOrg(orgId);
      const transactions = new OrgTransactionStore(harness.provider, new RecordingLogger());
      repos = createWorkflowRuntimeSqlRepos({
        provider: harness.provider,
        transactions,
        orgs,
        actors,
      });
    });

    afterAll(async () => {
      const session = await harness.provider.openOrg(orgId);
      await session.kysely.deleteFrom('workflow_runs').where('org_id', '=', orgId).execute();
      await session.kysely.deleteFrom('workflow_definitions').where('org_id', '=', orgId).execute();
      await harness.close();
    });

    test('persists runs, steps, attempts, events, human tasks and artifacts', async () => {
      const definitionId = crypto.randomUUID();
      const versionId = crypto.randomUUID();
      const run: WorkflowRunRecord = {
        id: crypto.randomUUID(),
        orgId,
        definitionId,
        versionId,
        currentAmendmentId: null,
        origin: 'api',
        initiator: null,
        status: 'queued',
        outcome: null,
        inputs: { value: 'pg' },
        outputs: null,
        verdict: null,
        usage: emptyRunUsage(),
        parentRunId: null,
        parentStepPath: null,
        idempotencyKey: `pg-${orgId}`,
        leaseOwner: null,
        leaseExpiresAt: null,
        leaseEpoch: 0,
        stopReason: null,
        errorCode: null,
        error: null,
        waitingReason: null,
        archivedAt: null,
        createdAt: NOW,
        startedAt: null,
        settledAt: null,
      };
      await repos.runs.insert(run);
      expect((await repos.runs.find(orgId, run.id))?.inputs).toEqual({ value: 'pg' });
      const claimed = await repos.runs.claimLease({
        orgId,
        runId: run.id,
        owner: 'pg-worker',
        now: NOW,
        expiresAt: '2026-01-02T03:05:00.000Z',
      });
      expect(claimed).toEqual({ claimed: true, leaseEpoch: 1 });

      const step: WorkflowStepRecord = {
        id: crypto.randomUUID(),
        runId: run.id,
        pathKey: 'root/agent:work',
        nodeId: 'work',
        nodeType: 'agent',
        status: 'running',
        currentAttempt: 1,
        inputHash: 'hash',
        input: { prompt: 'pg' },
        artifactRefs: [],
        error: null,
        startedAt: NOW,
        settledAt: null,
        pendingIdempotencyKey: 'pending-key',
      };
      await repos.steps.insert(step, orgId);
      await repos.steps.insertAttempt(
        {
          id: crypto.randomUUID(),
          stepId: step.id,
          attempt: 1,
          status: 'running',
          error: null,
          stallReason: null,
          childRunId: null,
          childThreadId: null,
          childWorkflowRunId: null,
          scriptRunId: null,
          humanTaskId: null,
          idempotencyKey: 'attempt-key',
          costUsd: 0,
          tokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          startedAt: NOW,
          settledAt: null,
          durationMs: null,
        },
        orgId,
      );
      expect((await repos.steps.find(run.id, step.pathKey, orgId))?.pendingIdempotencyKey).toBe(
        'pending-key',
      );
      expect(await repos.steps.countActiveAgentAttempts(orgId)).toBe(1);

      expect(
        (
          await repos.events.append({
            runId: run.id,
            orgId,
            type: 'run.queued',
            payload: { origin: 'api' },
            createdAt: NOW,
          })
        ).seq,
      ).toBe(1);

      const task: WorkflowHumanTaskRecord = {
        id: crypto.randomUUID(),
        orgId,
        runId: run.id,
        stepId: step.id,
        pathKey: step.pathKey,
        kind: 'approval',
        payload: { title: 'Approve on Postgres', allowAttachments: false },
        status: 'pending',
        response: null,
        respondedBy: null,
        deadlineAt: '2026-01-02T04:00:00.000Z',
        createdAt: NOW,
        answeredAt: null,
      };
      await repos.humanTasks.insert(task);
      expect(
        (
          await repos.humanTasks.answerIfPending(orgId, task.id, {
            status: 'answered',
            response: { kind: 'approval', decision: 'approved' },
            respondedBy: actors.byId.get('actor-user-1') ?? null,
            answeredAt: NOW,
          })
        )?.status,
      ).toBe('answered');

      await repos.artifacts.insert({
        id: crypto.randomUUID(),
        orgId,
        runId: run.id,
        stepId: step.id,
        pathKey: step.pathKey,
        name: 'pg.txt',
        storageRef: 'artifacts/pg.txt',
        bytes: 3,
        contentType: 'text/plain',
        retention: '1d',
        createdAt: NOW,
      });
      expect((await repos.artifacts.listByRun(orgId, run.id)).map((item) => item.name)).toEqual([
        'pg.txt',
      ]);
    });
  },
);
