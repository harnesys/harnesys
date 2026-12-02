import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { InMemoryTriggers } from '../addons.fakes.ts';
import { FakeRunCwd, FakeScriptProcess, FakeScriptRuns } from '../trigger-script.fakes.ts';
import { RunTriggerScriptsUseCase } from './run-trigger-scripts.use-case.ts';

class RecordingLogger extends Logger {
  warnings: { obj: object; msg: string }[] = [];

  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(obj: object, msg: string): void {
    this.warnings.push({ obj, msg });
  }
  error(): void {}
}

class RejectingPendingRuns extends FakeScriptRuns {
  override async savePending(): Promise<void> {
    throw new Error('db down');
  }
}

function deferredPayload(): string {
  return JSON.stringify({
    itemId: 'item-1',
    context: {
      orgId: 'org1',
      addonId: 'acme.tool',
      instanceId: 'inst1',
      triggerId: 'feed',
      threadId: 'th1',
      agentId: 'ag1',
      firedAt: '2026-01-01T00:00:00.000Z',
    },
    post: { script: { command: 'report' }, when: 'always' },
    cwd: '/workspace',
  });
}

function build(runs: FakeScriptRuns = new FakeScriptRuns()) {
  const logger = new RecordingLogger();
  const useCase = new RunTriggerScriptsUseCase(
    new FakeScriptProcess(),
    new FakeRunCwd(),
    runs,
    new InMemoryTriggers(),
    logger,
  );
  return { useCase, runs, logger };
}

describe('RunTriggerScriptsUseCase deferred post delivery', () => {
  test('delivery registers the post against the real run id and consumes the row', async () => {
    const { useCase, runs } = build();
    await runs.saveDeferred('org1', 'item-1', deferredPayload());
    await useCase.deliverDeferredPost('org1', 'item-1', 'run-9');
    expect(runs.pending.get('run-9')).toMatchObject({
      runId: 'run-9',
      instanceId: 'inst1',
      cwd: '/workspace',
    });
    expect(runs.deferred.has('item-1')).toBe(false);
  });

  test('an invalid payload warns, consumes the row and registers nothing', async () => {
    const { useCase, runs, logger } = build();
    await runs.saveDeferred('org1', 'item-1', 'not-json');
    await useCase.deliverDeferredPost('org1', 'item-1', 'run-9');
    expect(logger.warnings.map((entry) => entry.msg)).toEqual([
      'deferred trigger post payload invalid',
    ]);
    expect(runs.pending.size).toBe(0);
    expect(runs.deferred.has('item-1')).toBe(false);
  });

  test('delivery without a stored row is a no-op', async () => {
    const { useCase, runs, logger } = build();
    await useCase.deliverDeferredPost('org1', 'item-missing', 'run-9');
    expect(runs.pending.size).toBe(0);
    expect(logger.warnings).toHaveLength(0);
  });

  test('a failing post registration keeps the deferred row instead of losing the post', async () => {
    const { useCase, runs } = build(new RejectingPendingRuns());
    await runs.saveDeferred('org1', 'item-1', deferredPayload());
    await expect(useCase.deliverDeferredPost('org1', 'item-1', 'run-9')).rejects.toThrow('db down');
    expect(runs.deferred.has('item-1')).toBe(true);
  });
});
