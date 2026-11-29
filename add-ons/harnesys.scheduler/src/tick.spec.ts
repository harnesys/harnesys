import { describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { tick } from './tick.ts';

interface EmitCall {
  name: string;
  payload: unknown;
}

function missedScheduleHarness(options: { emitFails?: boolean } = {}) {
  const emitted: EmitCall[] = [];
  const updated: string[] = [];
  const nextRunAt = new Date(Date.now() - 48 * 3600_000).toISOString();
  const partial: Partial<AddonContext> = {
    db: {
      exec: async () => {},
      all: async (sql: string) => {
        if (sql.includes('from instances')) {
          return [
            {
              instanceId: 'inst-1',
              label: 'Nightly build',
              config: JSON.stringify({ cron: '0 9 * * *', miss_policy: 'skip' }),
              target: JSON.stringify({ threadId: 'thread-1', agentId: 'agent-1' }),
              instructions: 'run the suite',
            },
          ];
        }
        return [
          {
            instanceId: 'inst-1',
            cron: '0 9 * * *',
            status: 'active',
            nextRunAt,
            lastFiredAt: null,
            error: null,
          },
        ];
      },
      get: async () => null,
      run: async (sql: string) => {
        updated.push(sql);
        return { changes: 1, lastInsertRowid: 0 };
      },
      batch: async () => [],
    },
    log: {
      debug: async () => {},
      info: async () => {},
      warn: async () => {},
      error: async () => {},
    },
    org: {
      settings: async () => ({ timezone: 'UTC' }),
    },
    events: {
      emit: async (name: string, payload: unknown) => {
        emitted.push({ name, payload });
        if (options.emitFails === true) {
          throw new Error('bus is down');
        }
      },
    },
  };
  return { ctx: partial as AddonContext, emitted, updated, nextRunAt };
}

describe('schedule miss path', () => {
  test('emits harnesys.scheduler:schedules:missed with the planned payload', async () => {
    const { ctx, emitted, updated, nextRunAt } = missedScheduleHarness();
    await tick({ jobId: 'tick' }, ctx);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.name).toBe('harnesys.scheduler:schedules:missed');
    expect(emitted[0]?.payload).toEqual({
      instanceId: 'inst-1',
      label: 'Nightly build',
      cron: '0 9 * * *',
      scheduledFor: nextRunAt,
      action: 'miss_stale',
      missPolicy: 'skip',
    });
    expect(updated.some((sql) => sql.includes('update schedule_state'))).toBe(true);
  });

  test('emit failure does not break the tick', async () => {
    const { ctx, updated } = missedScheduleHarness({ emitFails: true });
    await tick({ jobId: 'tick' }, ctx);
    expect(updated.some((sql) => sql.includes('update schedule_state'))).toBe(true);
  });
});
