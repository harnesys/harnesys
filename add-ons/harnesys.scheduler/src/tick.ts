import type { AddonContext, JobHandler } from '@harnesys/sdk';
import { nextCronRunAt } from './cron.ts';
import { type DueDecision, type MissPolicy, planDueBatch } from './planner.ts';
import type { ScheduleTarget } from './store.ts';
import {
  advanceActive,
  isScheduleActive,
  listSchedules,
  markFailed,
  migrateLegacyDetail,
  recordFire,
} from './store.ts';
import { orgTimezone } from './trigger.ts';

const CATCHUP_WINDOW_SEC = 3600;
const CATCHUP_BATCH = 50;
const TICK_GRACE_SEC = 120;

export const tick: JobHandler = async (_params, ctx: AddonContext) => {
  const schedules = (await listSchedules(ctx)).filter(
    (row) => row.status === 'active' && row.nextRunAt !== null,
  );
  if (schedules.length === 0) {
    await migrateLegacyDetail(ctx);
    return;
  }
  const timezone = await orgTimezone(ctx);
  const now = new Date();
  const { planned } = planDueBatch(schedules, {
    now,
    catchupWindowSec: CATCHUP_WINDOW_SEC,
    catchupBatch: CATCHUP_BATCH,
    dueAtOf: (row) => new Date(row.nextRunAt ?? now.toISOString()),
    // The add-on only runs ticks while its host is online; overdue work is classified by age.
    onlineOf: () => true,
    missPolicyOf: (row) => row.missPolicy,
    scheduleIdOf: (row) => row.instanceId,
    graceSec: TICK_GRACE_SEC,
  });
  for (const { row, decision } of planned) {
    await handlePlanned(ctx, row, decision, now, timezone);
  }
  await migrateLegacyDetail(ctx);
};

interface PlannedRow {
  instanceId: string;
  name: string;
  cron: string;
  detail: string;
  missPolicy: MissPolicy;
  nextRunAt: string | null;
  target: ScheduleTarget;
}

async function handlePlanned(
  ctx: AddonContext,
  row: PlannedRow,
  decision: DueDecision,
  now: Date,
  timezone: string,
): Promise<void> {
  if (decision.action === 'wait') {
    return;
  }
  if (decision.action === 'miss_stale' || decision.action === 'miss_offline') {
    await emitMissed(ctx, row, decision.action);
    if (decision.needsInbox) {
      await openMissInbox(ctx, row, decision.action);
    }
    await advance(ctx, row, now, timezone);
    return;
  }
  if (!(await isScheduleActive(ctx, row.instanceId))) {
    return;
  }
  const scheduledFor = new Date(row.nextRunAt ?? now.toISOString());
  const result = await ctx.triggers.fire({
    instanceId: row.instanceId,
    runKey: decision.fireId ?? `schedule:${row.instanceId}:${scheduledFor.toISOString()}`,
    title: row.name,
    // Legacy config.detail is the trigger body until migrated into the host-attached instructions.
    text: row.detail,
    fields: [
      { label: 'Schedule', value: row.cron },
      { label: 'Scheduled for', value: scheduledFor.toISOString() },
    ],
  });
  if (result.outcome === 'failed') {
    await markFailed(ctx, row.instanceId, 'run dispatch failed');
    await ctx.log.warn('schedule fire failed, instance marked failed', {
      instanceId: row.instanceId,
    });
    return;
  }
  await recordFire(ctx, row.instanceId, now.toISOString());
  if (result.outcome === 'suppressed') {
    await ctx.log.warn('schedule fire suppressed, advancing anyway', {
      instanceId: row.instanceId,
      runKey: decision.fireId,
    });
  }
  if (result.outcome === 'queued') {
    await ctx.log.info('schedule fire queued on a busy thread, advancing anyway', {
      instanceId: row.instanceId,
      runKey: decision.fireId,
    });
  }
  if (result.outcome === 'notified') {
    await ctx.log.info('schedule fire delivered to a notification channel, advancing anyway', {
      instanceId: row.instanceId,
      runKey: decision.fireId,
    });
  }
  await advance(ctx, row, now, timezone);
}

async function emitMissed(
  ctx: AddonContext,
  row: PlannedRow,
  action: 'miss_stale' | 'miss_offline',
): Promise<void> {
  try {
    await ctx.events.emit('harnesys.scheduler:schedules:missed', {
      instanceId: row.instanceId,
      label: row.name,
      cron: row.cron,
      scheduledFor: row.nextRunAt ?? '',
      action,
      missPolicy: row.missPolicy,
    });
  } catch (error) {
    await ctx.log.warn('missed schedule event emit failed', {
      instanceId: row.instanceId,
      err: error instanceof Error ? error.message : String(error),
    });
  }
}

async function advance(
  ctx: AddonContext,
  row: { instanceId: string; cron: string },
  now: Date,
  timezone: string,
): Promise<void> {
  try {
    const nextRunAt = nextCronRunAt(row.cron, now, timezone);
    const advanced = await advanceActive(ctx, {
      instanceId: row.instanceId,
      cron: row.cron,
      nextRunAt,
    });
    if (!advanced) {
      await ctx.log.info('schedule paused while firing, not re-armed', {
        instanceId: row.instanceId,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'cron computation failed';
    await markFailed(ctx, row.instanceId, message);
  }
}

async function openMissInbox(
  ctx: AddonContext,
  row: PlannedRow,
  reason: 'miss_stale' | 'miss_offline',
): Promise<void> {
  const agentId = row.target.agentId;
  const threadId = row.target.threadId;
  if (agentId === undefined || threadId === undefined) {
    await ctx.log.info('missed script schedule has no agent target; skipping inbox item', {
      instanceId: row.instanceId,
    });
    return;
  }
  const interruptId = `schedule-miss:${row.instanceId}:${row.nextRunAt ?? 'none'}`;
  try {
    await ctx.approvals.request({
      interruptId,
      agentId,
      threadId,
      kind: 'question',
      question: `Schedule "${row.name}" missed (${reason === 'miss_stale' ? 'stale' : 'offline'})`,
      options: ['approve', 'deny'],
      context: {
        source: 'schedule',
        note: reason,
        tool: { name: 'schedule.miss', inputPreview: row.cron },
      },
    });
  } catch (error) {
    await ctx.log.warn('miss inbox request failed', {
      instanceId: row.instanceId,
      err: error instanceof Error ? error.message : String(error),
    });
  }
}
