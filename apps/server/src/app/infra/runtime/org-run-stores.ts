import { DEFAULT_PROMOTE_TRIAGE_RUBRIC } from '@harnesys/contracts';
import type { RunEventStore, RunLifecycleStore, RunRecord } from 'harnesys';
import { CONSOLE_LOGGER } from 'harnesys';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { findDecisionModelCoords } from '../../application/use-cases/memory/promote-triage.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import { observeCancelledRun } from '../../domain/approval/cancelled-run-approvals.ts';
import type { ParkFileRuntime } from '../../domain/approval/park-observer.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { AgentMemoryPassAdapter } from '../agent-memory/agent-memory-pass.adapter.ts';
import { AgentPromotionAdapter } from '../agent-memory/agent-promotion.adapter.ts';
import {
  decisionModelIdOf,
  embedModelIdOf,
  triageRubricOf,
} from '../memory/org-memory-settings.store.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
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
import type { SqliteRunStoreSession } from './run-append-context.ts';
import { type RunEventAppendListener, SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';
import { withWaitGateSignal } from './wait-ticker.ts';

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

export async function openRunStoreSession(
  provider: PersistenceProvider,
  orgId: string,
): Promise<SqliteRunStoreSession> {
  const session = await provider.openOrg(orgId);
  if (session.sqlite === undefined || session.db === undefined) {
    throw new RunStoreSqliteSessionRequiredError(orgId);
  }
  return {
    kysely: session.kysely,
    kyselyReader: session.kyselyReader,
    sqlite: session.sqlite,
    db: session.db,
  };
}

class RunStoreSqliteSessionRequiredError extends Error {
  constructor(orgId: string) {
    super(`org runtime requires a sqlite session for org ${orgId}`);
  }
}

export function createOrgRunStores(
  deps: OrgRuntimeDeps,
  session: SqliteRunStoreSession,
  parkRuntime?: OrgParkRuntimeDeps,
  onAppend?: RunEventAppendListener,
): OrgRunStores {
  const modelsPort = createOrgModelsPort(deps.orgId, deps.providers, deps.models, deps.secrets);
  let consolidate: ConsolidateThreadUseCase | undefined;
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
    ...(deps.approvalEvents === undefined ? {} : { approvalEvents: deps.approvalEvents }),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
    ...(fileRuntime === undefined ? {} : { fileRuntime }),
  });
  const prepareCursors = createCompactionCursorPreparer();
  const runEvents = new SqliteRunEventStore({
    session,
    orgId: deps.orgId,
    transactions: deps.transactions,
    prepare: (tx, runId, threadId, events) =>
      prepareCursors(tx, runId, threadId, prepareUsageEvents(tx, runId, threadId, events)),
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
                threadAgents: deps.threadAgents,
                agents: deps.agents,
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
          consolidate ??= buildConsolidationUseCase(deps, session, modelsPort, runEvents);
          enqueueConsolidation(consolidationQueues, threadId, () => {
            const run = consolidate?.execute(deps.orgId, threadId, runId) ?? Promise.resolve();
            return run;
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
      appendWithinTx: async (tx, runId, threadId, events, context) => {
        const assigned = await runEvents.appendWithinTx(tx, runId, threadId, events);
        const approvals = deps.approvals;
        if (context?.park === true && approvals) {
          await requestRunParkApprovals({
            orgId: deps.orgId,
            provider: deps.persistence,
            approvals,
            approvalEvents: deps.approvalEvents,
            runId,
            threadId,
            events: assigned,
            ...(fileRuntime === undefined ? {} : { fileRuntime }),
            onError: (error, park) =>
              deps.logger
                ?.child('run-parks')
                .warn(
                  { error, orgId: deps.orgId, runId, askId: park.askId },
                  'park approval request failed',
                ),
          });
        }
        return assigned;
      },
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

function pinnedEmbeddingRef(
  deps: OrgRuntimeDeps,
  db: OrgSqliteDb,
): { provider: string; model: string } | undefined {
  const modelId = embedModelIdOf(db, deps.orgId);
  if (!modelId) {
    return undefined;
  }
  const model = deps.models.findById(deps.orgId, modelId);
  const provider = model ? deps.providers.findById(deps.orgId, model.providerId) : undefined;
  return model && provider ? { provider: provider.name, model: model.name } : undefined;
}

function modelCoordsOf(deps: OrgRuntimeDeps) {
  return (agent: { modelId: string }) => {
    const model = deps.models.findById(deps.orgId, agent.modelId);
    const provider = model ? deps.providers.findById(deps.orgId, model.providerId) : undefined;
    return model && provider
      ? { provider: provider.name, model: model.name, modelId: model.id }
      : undefined;
  };
}

function buildConsolidationUseCase(
  deps: OrgRuntimeDeps,
  session: SqliteRunStoreSession,
  modelsPort: ReturnType<typeof createOrgModelsPort>,
  runEvents: RunEventStore,
): ConsolidateThreadUseCase {
  const embeddings = new StudioEmbeddings({
    providers: deps.providers,
    models: deps.models,
    orgId: deps.orgId,
    modelRef: pinnedEmbeddingRef(deps, session.db),
    resolveApiKey: (provider) =>
      resolveProviderApiKey(deps.secrets, deps.orgId, provider.id, provider.apiKey),
  });
  const agentModelCoords = modelCoordsOf(deps);
  const quota = deps.modelQuotaFactory?.forOrg(deps.orgId);
  const memory = new AgentMemoryPassAdapter(deps.layout, deps.transactions, embeddings);
  const promotions = new AgentPromotionAdapter(deps.layout, deps.transactions);
  const consolidateModelCoords = (modelId: string) => {
    const model = deps.models.findById(deps.orgId, modelId);
    const provider = model ? deps.providers.findById(deps.orgId, model.providerId) : undefined;
    return model && provider
      ? { provider: provider.name, model: model.name, modelId: model.id }
      : undefined;
  };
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
      episodic: new OrgEpisodicPort(session.db),
      agentModelCoords,
      consolidateModelCoords,
    }),
    promote: new PromoteFactsUseCase({
      promotions,
      logger: CONSOLE_LOGGER,
      triageRubric: triageRubricOf(session.db, deps.orgId) ?? DEFAULT_PROMOTE_TRIAGE_RUBRIC,
      models: modelsPort,
      ...(quota ? { quota } : {}),
      decisionCoords: () =>
        findDecisionModelCoords({
          orgId: deps.orgId,
          providers: deps.providers,
          models: deps.models,
          decisionModelId: decisionModelIdOf(session.db, deps.orgId),
        }),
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
