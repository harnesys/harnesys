import { describe, expect, test } from 'bun:test';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import {
  buildUseCase,
  createBody,
  ORG_ID,
  sourceRecord,
} from './create-issue.use-case.spec-support.ts';
import {
  MemoryIssueExecutions,
  StubEvents,
  StubIssueFire,
} from './create-issue.use-case.work-fakes.ts';

class RacyPrecheckIssues extends MemoryIssues {
  missesLeft = 2;
  prechecks = 0;

  override async findByBoardAndClientKey(
    orgId: string,
    boardId: string,
    clientKey: string,
  ): Promise<IssueRecord | undefined> {
    this.prechecks += 1;
    if (this.missesLeft > 0) {
      this.missesLeft -= 1;
      return undefined;
    }
    return super.findByBoardAndClientKey(orgId, boardId, clientKey);
  }
}

describe('CreateIssueUseCase clientKey idempotency', () => {
  test('duplicate clientKey returns the existing card, created:false, zero side effects', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const events = new StubEvents();
    const useCase = buildUseCase({ fire, executions, source: sourceRecord(), events });

    const first = await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ clientKey: 'cron-2026-12-10' }),
    });
    expect(first.created).toBe(true);

    const second = await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ clientKey: 'cron-2026-12-10' }),
    });

    expect(second.created).toBe(false);
    expect(second.issue.id).toBe(first.issue.id);
    expect(second.issue.clientKey).toBe('cron-2026-12-10');
    expect(fire.requests).toHaveLength(1);
    expect(executions.rows.size).toBe(1);
    expect(events.emitted).toHaveLength(1);
  });

  test('unique-index race: insert throws duplicate, re-read returns the existing card without side effects', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const events = new StubEvents();
    const issues = new RacyPrecheckIssues();
    const useCase = buildUseCase({ fire, executions, source: sourceRecord(), events, issues });

    const first = await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ clientKey: 'cron-race' }),
    });
    expect(first.created).toBe(true);
    expect(issues.prechecks).toBe(1);

    const second = await useCase.execute({
      orgId: ORG_ID,
      body: createBody({ clientKey: 'cron-race' }),
    });

    expect(issues.prechecks).toBe(3);
    expect(second.created).toBe(false);
    expect(second.issue.id).toBe(first.issue.id);
    expect(fire.requests).toHaveLength(1);
    expect(executions.rows.size).toBe(1);
    expect(events.emitted).toHaveLength(1);
  });

  test('creates without clientKey are unaffected and never collide', async () => {
    const fire = new StubIssueFire();
    const executions = new MemoryIssueExecutions();
    const useCase = buildUseCase({ fire, executions, source: sourceRecord() });

    const first = await useCase.execute({ orgId: ORG_ID, body: createBody({}) });
    const second = await useCase.execute({ orgId: ORG_ID, body: createBody({}) });

    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(first.issue.id).not.toBe(second.issue.id);
    expect(fire.requests).toHaveLength(2);
    expect(executions.rows.size).toBe(2);
  });
});
