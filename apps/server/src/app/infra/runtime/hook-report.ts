import type { HookRunReport, RunEventStore } from 'harnesys';
import { HookRunStorePort } from '../../domain/agent/hook-run-store.port.ts';

export function createHookReport(input: {
  orgId: string;
  hookRuns: HookRunStorePort;
  events: RunEventStore;
}): (report: HookRunReport) => void {
  return (report: HookRunReport): void => {
    try {
      const recorded = input.hookRuns.record(input.orgId, {
        agentId: report.agentId ?? '',
        hookId: report.hookId,
        event: report.event,
        handlerType: report.handlerType,
        status: report.status,
        durationMs: report.durationMs,
        ...(report.summary !== undefined ? { summary: report.summary } : {}),
        ...(report.errorCode !== undefined ? { errorCode: report.errorCode } : {}),
        effects: report.effects,
        ...(report.runId !== undefined ? { runId: report.runId } : {}),
        ...(report.threadId !== undefined ? { threadId: report.threadId } : {}),
      });
      void recorded.catch(() => undefined);
    } catch {
      // запись в hook_runs не должна ронять прогон
    }
    publishHookEvent(input, report);
  };
}

function publishHookEvent(input: { events: RunEventStore }, report: HookRunReport): void {
  const runId = report.runId;
  const threadId = report.threadId;
  if (runId === undefined || threadId === undefined) {
    return;
  }
  try {
    const appended = input.events.appendForThread(threadId, runId, [
      {
        type: 'hook',
        hookId: report.hookId,
        event: report.event,
        status: report.status,
        handlerType: report.handlerType,
        ...(report.summary !== undefined ? { summary: report.summary } : {}),
        durationMs: report.durationMs,
      },
    ]);
    void Promise.resolve(appended).catch(() => {});
  } catch {
    // публикация события не должна ронять прогон
  }
}
