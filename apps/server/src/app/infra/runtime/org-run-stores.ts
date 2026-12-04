import { DEFAULT_PROMOTE_TRIAGE_RUBRIC } from '@harnesys/contracts';
import type { RunEventStore, RunLifecycleStore, RunRecord, SessionEvent } from 'harnesys';
import { CONSOLE_LOGGER, primaryModelRefOfGraph } from 'harnesys';
import { agentGraphOfConfig } from '../../application/agents/agent-graph.ts';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { observeCancelledRun } from '../../domain/approval/cancelled-run-approvals.ts';
import type { ParkFileRuntime } from '../../domain/approval/park-observer.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { AgentMemoryPassAdapter } from '../agent-memory/agent-memory-pass.adapter.ts';
import { AgentPromotionAdapter } from '../agent-memory/agent-promotion.adapter.ts';
import { OrgMemorySettingsStore } from '../memory/org-memory-settings.store.ts';
import { pinnedEmbeddingRefOf } from '../memory/pinned-embedding-ref.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { createApprovalReconcile } from './approval-reconcile.ts';
import { handleAgentMentions } from './group-mentions.ts';
import { observeRunTerminal } from './observe-run-terminal.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { OrgEpisodicPort } from './packs/org-episodic.port.ts';
import { createCompactionCursorPreparer } from './prepare-compaction-cursors.ts';
import { cachedTargetOf, type TargetCache } from './prepare-org-target.ts';
import { prepareUsageEvents } from './prepare-usage-events.ts';
import { requestRunParkApprovals } from './request-approval-for-park.ts';
import {
  type RunEventAppendWithinTx,
  type RunStoreSession,
  runStoreSessionOf,
} from './run-append-context.ts';
import { prepareRunEventAuthors } from './run-event-authors.ts';
import { type RunEventAppendListener, SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';
import { withWaitGateSignal } from './wait-ticker.ts';

export type OrgRunStoreDeps = Pick<
  OrgRuntimeDeps,
  | 'orgId'
  | 'persistence'
  | 'transactions'
  | 'providers'
  | 'models'
  | 'secrets'
  | 'agents'
  | 'catalog'
  | 'threads'
  | 'threadMembers'
  | 'actors'
  | 'machineConfig'
  | 'approvals'
  | 'approvalRequests'
  | 'approvalEvents'
  | 'issueEvents'
  | 'issueExecutions'
  | 'worktrees'
  | 'waitGate'
  | 'modelQuotaFactory'
  | 'logger'
>;

export interface OrgRunStores {
  runEvents: SqliteRunEventStore;
  runLifecycle: RunLifecycleStore;
  reconcileApprovals: () => Promise<void>;
  shouldReap: (record: RunRecord) => Promise<boolean>;
}

export interface OrgParkRuntimeDeps {
  targetCache: TargetCache;
}

export function deferAfterCommit(
  transactions: OrgTransactionPort,
  orgId: string,
  work: () => void,
): void {
  transactions.afterCommit(orgId, () => queueMicrotask(work));
}

export function appendAfterPark(
  transactions: OrgTransactionPort,
  orgId: string,
  append: RunEventAppendWithinTx,
  dispatch: (runId: string, threadId: string, events: SessionEvent[]) => void,
): RunEventAppendWithinTx {
  return async (executor, runId, threadId, events, context) => {
    const assigned = await append(executor, runId, threadId, events);
    if (context?.park === true) {
      deferAfterCommit(transactions, orgId, () => dispatch(runId, threadId, assigned));
    }
    return assigned;
  };
}

export async function openRunStoreSession(
  provider: PersistenceProvider,
  orgId: string,
): Promise<RunStoreSession> {
  const session = await provider.openOrg(orgId);
  return runStoreSessionOf(session);
}

export function createOrgRunStores(
  deps: OrgRunStoreDeps,
  session: RunStoreSession,
  parkRuntime?: OrgParkRuntimeDeps,
  onAppend?: RunEventAppendListener,
): OrgRunStores {
  const modelsPort = createOrgModelsPort(deps.orgId, deps.providers, deps.models, deps.secrets);
  let consolidate: Promise<ConsolidateThreadUseCase> | undefined;
  const consolidationQueues = new Map<string, Promise<void>>();
  const fileRuntime =
    parkRuntime &&
    ((threadId: string): ParkFileRuntime | undefined => {
      const cwd = cachedTargetOf(parkRuntime.targetCache, threadId)?.cwd;
      if (cwd === undefined) {
        return undefined;
      }
      return {
        host: deps.machineConfig.get().id,
        cwd,
        runtime: cachedTargetOf(parkRuntime.targetCache, threadId)?.runtime ?? 'host',
      };
    });
  const reconcile = createApprovalReconcile({
    provider: deps.persistence,
    orgId: deps.orgId,
    ...(deps.approvals === undefined ? {} : { approvals: deps.approvals }),
    ...(deps.approvalRequests === undefined ? {} : { approvalRequests: deps.approvalRequests }),
    ...(deps.approvalEvents === undefined ? {} : { approvalEvents: deps.approvalEvents }),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
    ...(fileRuntime === undefined ? {} : { fileRuntime }),
  });
  const prepareCursors = createCompactionCursorPreparer();
  const requestParkApprovals = (runId: string, threadId: string, events: SessionEvent[]): void => {
    const requests = deps.approvalRequests;
    if (requests === undefined) {
      return;
    }
    void requestRunParkApprovals({
      orgId: deps.orgId,
      provider: deps.persistence,
      requests,
      runId,
      threadId,
      events,
      ...(fileRuntime === undefined ? {} : { fileRuntime }),
      ...(deps.logger === undefined ? {} : { logger: deps.logger }),
      onError: (error, park) =>
        deps.logger
          ?.child('run-parks')
          .warn(
            { error, orgId: deps.orgId, runId, askId: park.askId },
            'park approval request failed',
          ),
    }).catch((error: unknown) => {
      deps.logger
        ?.child('run-parks')
        .warn({ error, orgId: deps.orgId, runId }, 'park approval dispatch failed');
    });
  };
  const runEvents = new SqliteRunEventStore({
    session,
    orgId: deps.orgId,
    transactions: deps.transactions,
    prepare: async (tx, orgId, runId, threadId, events) => {
      const preparedUsage = await prepareUsageEvents(tx, orgId, runId, threadId, events);
      const preparedAuthors = await prepareRunEventAuthors(tx, orgId, runId, preparedUsage);
      return prepareCursors(tx, orgId, runId, threadId, preparedAuthors);
    },
    ...(onAppend === undefined ? {} : { onAppend }),
    observe: async (_tx, runId, threadId, events) => {
      deferAfterCommit(deps.transactions, deps.orgId, () => {
        void observeRunTerminal(
          {
            orgId: deps.orgId,
            logger: CONSOLE_LOGGER,
            ...(deps.issueEvents ? { events: deps.issueEvents } : {}),
            ...(deps.issueExecutions ? { issueExecutions: deps.issueExecutions } : {}),
            ...(deps.worktrees ? { worktrees: deps.worktrees } : {}),
          },
          runId,
          events,
        );
      });
      if (deps.approvals) {
        const cancelled = await observeCancelledRun(
          { approvals: deps.approvals },
          deps.orgId,
          runId,
          events,
        );
        if (deps.approvalEvents !== undefined && cancelled.length > 0) {
          deferAfterCommit(deps.transactions, deps.orgId, () => {
            for (const approval of cancelled) {
              deps.approvalEvents?.emit(deps.orgId, { type: 'cancelled', approval });
            }
          });
        }
      }
      if (events.some((event) => event.type === 'run.completed')) {
        deferAfterCommit(deps.transactions, deps.orgId, async () => {
          try {
            const queued = await handleAgentMentions(
              {
                orgId: deps.orgId,
                transactions: deps.transactions,
                persistence: deps.persistence,
                threads: deps.threads,
                threadMembers: deps.threadMembers,
                actors: deps.actors,
              },
              { runId, threadId },
              events,
            );
            if (queued) {
              deps.logger
                ?.child('agent-mentions')
                .info({ threadId, runId }, 'agent mention queued a follow-up run');
            }
          } catch (error) {
            deps.logger?.child('agent-mentions').warn(
              {
                threadId,
                runId,
                reason: error instanceof Error ? error.message : String(error),
              },
              'agent mention handling failed',
            );
          }
        });
        deferAfterCommit(deps.transactions, deps.orgId, () => {
          consolidate ??= buildConsolidationUseCase(deps, modelsPort, runEvents);
          void consolidate
            .then((useCase) =>
              enqueueConsolidation(consolidationQueues, threadId, () =>
                useCase.execute(deps.orgId, threadId, runId),
              ),
            )
            .catch((error: unknown) => {
              consolidate = undefined;
              deps.logger?.child('memory-pass').warn(
                {
                  orgId: deps.orgId,
                  threadId,
                  runId,
                  reason: error instanceof Error ? error.message : String(error),
                },
                'memory consolidation setup failed',
              );
            });
        });
      }
    },
  });
  const runLifecycle = withWaitGateSignal(
    new SqliteRunLifecycleStore({
      session,
      orgId: deps.orgId,
      transactions: deps.transactions,
      appendWithinTx: appendAfterPark(
        deps.transactions,
        deps.orgId,
        (tx, runId, threadId, events) => runEvents.appendWithinTx(tx, runId, threadId, events),
        requestParkApprovals,
      ),
      ...(onAppend === undefined ? {} : { onAppend }),
    }),
    () => deps.waitGate?.hold(deps.orgId),
  );
  return {
    runEvents,
    runLifecycle,
    reconcileApprovals: reconcile.reconcile,
    shouldReap: reconcile.shouldReap,
  };
}
function modelCoordsOf(deps: OrgRunStoreDeps) {
  return async (agent: AgentRecord) =>
    deps.catalog.coordsOfRef(primaryModelRefOfGraph(agentGraphOfConfig(agent.config)));
}
async function buildConsolidationUseCase(
  deps: OrgRunStoreDeps,
  modelsPort: ReturnType<typeof createOrgModelsPort>,
  runEvents: RunEventStore,
): Promise<ConsolidateThreadUseCase> {
  const settings = new OrgMemorySettingsStore(deps.persistence);
  const embeddings = new StudioEmbeddings({
    providers: deps.providers,
    models: deps.models,
    orgId: deps.orgId,
    modelRefProvider: () =>
      pinnedEmbeddingRefOf(deps.persistence, deps.orgId, deps.providers, deps.models),
    resolveApiKey: (provider) =>
      resolveProviderApiKey(deps.secrets, deps.orgId, provider.id, provider.apiKey),
  });
  const agentModelCoords = modelCoordsOf(deps);
  const quota = deps.modelQuotaFactory?.forOrg(deps.orgId);
  const memory = new AgentMemoryPassAdapter(deps.persistence, deps.transactions, embeddings);
  const promotions = new AgentPromotionAdapter(deps.persistence, deps.transactions);
  const consolidateModelCoords = async (modelId: string) => deps.catalog.coordsOf(modelId);
  return new ConsolidateThreadUseCase({
    memory,
    models: modelsPort,
    events: runEvents,
    agents: deps.agents,
    logger: CONSOLE_LOGGER,
    ...(quota ? { quota } : {}),
    agentModelCoords,
    consolidateModelCoords,
    reflect: new ReflectThreadUseCase({
      memory,
      models: modelsPort,
      events: runEvents,
      logger: CONSOLE_LOGGER,
      ...(quota ? { quota } : {}),
      episodic: new OrgEpisodicPort(deps.persistence),
      agentModelCoords,
      consolidateModelCoords,
    }),
    promote: new PromoteFactsUseCase({
      promotions,
      logger: CONSOLE_LOGGER,
      triageRubric: (await settings.triageRubric(deps.orgId)) ?? DEFAULT_PROMOTE_TRIAGE_RUBRIC,
      models: modelsPort,
      ...(quota ? { quota } : {}),
      decisionCoords: async () =>
        deps.catalog.decisionCoords(await settings.decisionModelId(deps.orgId)),
    }),
  });
}
function enqueueConsolidation(
  queues: Map<string, Promise<void>>,
  threadId: string,
  task: () => Promise<void>,
): void {
  const tail = queues.get(threadId) ?? Promise.resolve();
  const chained = tail
    .then(task)
    .catch(() => {})
    .finally(() => {
      if (queues.get(threadId) === chained) {
        queues.delete(threadId);
      }
    });
  queues.set(threadId, chained);
}
