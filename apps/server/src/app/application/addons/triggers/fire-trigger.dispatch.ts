import type { Logger } from '@harnesys/brix';
import { TRIGGER_HUMAN_ORIGIN } from '@harnesys/studio-shared';
import type { TriggerFireOutcomeCode } from '../../../domain/addons/run-dispatch.ts';
import { triggerFireClientEventId } from '../../../domain/addons/trigger-fire-key.ts';
import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { RunDispatchPort } from '../run-dispatch.port.ts';
import { type FireScriptContext, scriptContextOf } from './fire-script-context.ts';
import type { RunTriggerScriptsUseCase } from './run-trigger-scripts.use-case.ts';

export interface TriggerDispatchDeps {
  logger: Logger;
  dispatch: RunDispatchPort;
  executor: LocalExecutorPort;
  scripts: RunTriggerScriptsUseCase;
}

export async function dispatchTriggerAgent(
  deps: TriggerDispatchDeps,
  context: FireScriptContext,
  text: string,
  cwd: string | null,
): Promise<{ outcome: TriggerFireOutcomeCode; runId: string | null }> {
  const { input, instance, target } = context;
  const threadId = context.threadId;
  if (threadId === undefined) {
    deps.logger.warn(
      { orgId: input.orgId, instanceId: input.instanceId, runKey: input.runKey },
      'agent dispatch skipped: trigger target has no thread',
    );
    return { outcome: 'failed', runId: null };
  }
  const dispatched = await deps.dispatch.dispatch({
    orgId: input.orgId,
    threadId,
    agentId: target.agentId ?? '',
    text,
    origin: TRIGGER_HUMAN_ORIGIN,
    runKey: input.runKey,
    correlationId: input.correlationId,
    triggerInstanceId: instance.id,
    ...(target.modeId === undefined ? {} : { mode: target.modeId }),
    ...(input.payload === undefined ? {} : { payload: input.payload }),
    actorUserId: instance.createdByUserId,
  });
  if (dispatched.outcome !== 'busy') {
    return dispatched;
  }
  if (!target.agentId) {
    deps.logger.warn(
      { orgId: input.orgId, instanceId: input.instanceId, runKey: input.runKey },
      'busy trigger fire cannot be queued: target agent is missing',
    );
    return { outcome: 'failed', runId: null };
  }
  const enqueued = await deps.executor.enqueueThreadMessage(input.orgId, {
    threadId,
    text,
    targetAgentIds: [target.agentId],
    origin: TRIGGER_HUMAN_ORIGIN,
    clientEventId: triggerFireClientEventId(input.instanceId, input.runKey),
    threadScoped: true,
    ...(target.modeId === undefined ? {} : { mode: target.modeId }),
  });
  const itemId = enqueued.itemIds[0];
  if (context.scripts?.post !== undefined && itemId !== undefined) {
    const postCwd =
      cwd ?? (await deps.scripts.resolveCwd({ orgId: input.orgId, threadId: threadId }));
    await deps.scripts.registerDeferredPost({
      itemId,
      context: scriptContextOf(context),
      post: context.scripts.post,
      cwd: postCwd,
    });
  }
  return { outcome: 'queued', runId: null };
}
