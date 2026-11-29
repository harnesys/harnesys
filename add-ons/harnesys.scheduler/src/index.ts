import type { AddonContext, RouteHandler, TriggerPair } from '@harnesys/sdk';
import { defineAddon, startAddonProcess } from '@harnesys/sdk';
import { listSchedules } from './store.ts';
import { tick } from './tick.ts';
import { schedulerTrigger } from './trigger.ts';

const ADDON_ID = 'harnesys.scheduler';
const ADDON_VERSION = '1.5.0';

const schedules: RouteHandler = async (_request, ctx: AddonContext) => {
  const rows = await listSchedules(ctx);
  return {
    status: 200,
    body: {
      rows: rows.map((row) => ({
        instanceId: row.instanceId,
        name: row.name,
        cron: row.cron,
        status: row.status,
        nextRunAt: row.nextRunAt,
        lastFiredAt: row.lastFiredAt,
        error: row.error,
        threadId: row.target.threadId,
      })),
    },
  };
};

const missedSubscription: TriggerPair = {
  start: async () => {},
  stop: async () => {},
};

export const addon = defineAddon({
  triggers: { 'scheduler.cron': schedulerTrigger, missed: missedSubscription },
  jobs: { tick },
  routes: { schedules },
});

if (import.meta.main) {
  await startAddonProcess({
    definition: addon,
    addon: { id: ADDON_ID, version: ADDON_VERSION },
  });
}
