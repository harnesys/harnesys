import { describe, expect, test } from 'bun:test';
import type { GetWorkflowRunResponse, WorkflowHumanTask, WorkflowRun } from '@harnesys/contracts';
import { workflowRunQueryKey, workflowRunsQueryKey } from '@/shared/api/workflows';
import {
  applyWorkflowHumanTaskToRunCache,
  applyWorkflowRunsWatchFrame,
  syncWorkflowRunDetailCache,
  upsertWorkflowStepInRunCache,
} from './workflow-watch';
import {
  guardedClient,
  ORG_ID,
  RUN_ID,
  run,
  runFrame,
  step,
  task,
  WORKFLOW_ID,
} from './workflow-watch-test-fixtures';

describe('workflow run watch cache updates', () => {
  test('run frame updates run lists, run detail and human tasks without refetching', () => {
    const { queryClient, counters } = guardedClient();
    const listKey = workflowRunsQueryKey(ORG_ID, { workflowId: WORKFLOW_ID, limit: 50 });
    const detailKey = workflowRunQueryKey(ORG_ID, RUN_ID);
    const taskKey = ['workflow-human-tasks', ORG_ID, 'inbox', 'item-1'] as const;
    const running = run({ status: 'running' });
    const runningTask = task();
    queryClient.setQueryData(listKey, [running]);
    queryClient.setQueryData<GetWorkflowRunResponse>(detailKey, {
      run: running,
      steps: [step()],
      humanTasks: [runningTask],
      amendments: [],
      artifacts: [],
    });
    queryClient.setQueryData(taskKey, runningTask);

    const settled = run({
      status: 'completed',
      outcome: 'completed',
      settledAt: '2026-01-01T00:00:05.000Z',
    });
    const answered = task({ status: 'answered', answeredAt: '2026-01-01T00:00:04.000Z' });
    applyWorkflowRunsWatchFrame(
      queryClient,
      ORG_ID,
      runFrame({ type: 'settled', run: settled, humanTask: answered }),
    );

    expect(queryClient.getQueryData<WorkflowRun[]>(listKey)?.[0]).toEqual(settled);
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)).toMatchObject({
      run: settled,
      humanTasks: [answered],
    });
    expect(queryClient.getQueryData<WorkflowHumanTask>(taskKey)?.status).toBe('answered');
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });

  test('run frame respects cached list filters and removes runs that stop matching', () => {
    const { queryClient } = guardedClient();
    const runningFilter = workflowRunsQueryKey(ORG_ID, { status: 'running', limit: 50 });
    const allFilter = workflowRunsQueryKey(ORG_ID, { limit: 50 });
    const running = run({ status: 'running' });
    queryClient.setQueryData(runningFilter, [running]);
    queryClient.setQueryData(allFilter, [running]);

    const completed = run({ status: 'completed', outcome: 'completed' });
    applyWorkflowRunsWatchFrame(queryClient, ORG_ID, runFrame({ run: completed }));

    expect(queryClient.getQueryData<WorkflowRun[]>(runningFilter)).toEqual([]);
    expect(queryClient.getQueryData<WorkflowRun[]>(allFilter)?.[0]?.status).toBe('completed');
  });

  test('archived run frames skip active-only cached lists', () => {
    const { queryClient } = guardedClient();
    const activeFilter = workflowRunsQueryKey(ORG_ID, { limit: 50 });
    const archivedFilter = workflowRunsQueryKey(ORG_ID, { limit: 50, includeArchived: true });
    const activeRun = run();
    queryClient.setQueryData(activeFilter, [activeRun]);
    queryClient.setQueryData(archivedFilter, [activeRun]);

    const archived = run({ archivedAt: '2026-01-01T00:00:03.000Z' });
    applyWorkflowRunsWatchFrame(queryClient, ORG_ID, runFrame({ run: archived }));

    expect(queryClient.getQueryData<WorkflowRun[]>(activeFilter)).toEqual([]);
    expect(queryClient.getQueryData<WorkflowRun[]>(archivedFilter)?.[0]?.archivedAt).toBe(
      '2026-01-01T00:00:03.000Z',
    );
  });

  test('run detail helpers sync stream state, steps and human task responses directly', () => {
    const { queryClient, counters } = guardedClient();
    const listKey = workflowRunsQueryKey(ORG_ID, { limit: 50 });
    const detailKey = workflowRunQueryKey(ORG_ID, RUN_ID);
    queryClient.setQueryData(listKey, [run()]);
    queryClient.setQueryData<GetWorkflowRunResponse>(detailKey, {
      run: run(),
      steps: [step({ status: 'running' })],
      humanTasks: [],
      amendments: [],
      artifacts: [],
    });

    const finishedStep = step({ status: 'ok', output: { ok: true } });
    syncWorkflowRunDetailCache(queryClient, ORG_ID, RUN_ID, {
      run: run({ status: 'running' }),
      steps: [finishedStep],
      humanTasks: [task()],
    });
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)).toMatchObject({
      steps: [finishedStep],
      humanTasks: [task()],
    });
    expect(queryClient.getQueryData<WorkflowRun[]>(listKey)?.[0]?.id).toBe(RUN_ID);

    const retriedStep = step({ status: 'queued', currentAttempt: 2 });
    upsertWorkflowStepInRunCache(queryClient, ORG_ID, RUN_ID, retriedStep);
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)?.steps[0]).toEqual(
      retriedStep,
    );

    const answered = task({ status: 'answered' });
    applyWorkflowHumanTaskToRunCache(queryClient, ORG_ID, RUN_ID, answered);
    expect(queryClient.getQueryData<GetWorkflowRunResponse>(detailKey)?.humanTasks[0]).toEqual(
      answered,
    );
    expect(counters).toEqual({ invalidations: 0, fetches: 0 });
  });
});
