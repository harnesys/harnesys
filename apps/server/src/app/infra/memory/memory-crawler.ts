import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { MemoryPassAgentRow, MemoryPassResult } from '@harnesys/contracts';
import { parseMemoryPolicy } from '@harnesys/contracts';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  AgentPromotionStorePort,
  AgentSemanticStorePort,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryCrawlerPort } from '../../domain/agent/memory-crawler.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { packsFromConfig } from '../runtime/agent-definition.mapper.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import {
  type AgentCrawlDelta,
  countFacts,
  countPromotions,
  crawlDue,
  cursorMoved,
  latestRunIdOf,
  MEMORY_CRAWL_INTERVAL_MS,
  recentThreadIdsOf,
  summaryOf,
} from './memory-crawl-queries.ts';
import {
  consolidateUseCaseOf,
  type MemoryUseCaseDeps,
  promoteUseCaseOf,
  reflectUseCaseOf,
} from './memory-crawl-use-cases.ts';
import {
  backfillMissingEmbeddings,
  purgeExpiredArchivedFacts,
  purgeOrgExpiredRetrievals,
} from './memory-maintenance.ts';
import { findConsolidationCursor } from './org-memory-consolidation.store.ts';
import { findReflectedAt } from './org-memory-reflect.store.ts';
import { OrgMemorySettingsStore } from './org-memory-settings.store.ts';

const MEMORY_CRAWL_FIRST_DELAY_MS = 60_000;
@Injectable()
export class MemoryCrawler extends MemoryCrawlerPort implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private readonly useCases: MemoryUseCaseDeps;
  private readonly settings: OrgMemorySettingsStore;
  private firstTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private pass: Promise<void> | undefined;
  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly provider: PersistenceProvider,
    private readonly agents: AgentRegistryPort,
    providers: LlmProviderPort,
    models: LlmModelPort,
    secrets: SecretStorePort,
    private readonly modelGateFactory: ModelGateFactoryPort,
    transactions: OrgTransactionPort,
    private readonly promotions: AgentPromotionStorePort,
    private readonly semantic: AgentSemanticStorePort,
    logger: Logger,
  ) {
    super();
    this.log = logger.child('memory-crawler');
    this.useCases = {
      providers,
      models,
      secrets,
      agents: this.agents,
      transactions,
      promotions: this.promotions,
      persistence: this.provider,
      logger: this.log,
    };
    this.settings = new OrgMemorySettingsStore(provider);
  }

  onModuleInit(): void {
    this.firstTimer = setTimeout(() => {
      this.pass = this.runPass();
    }, MEMORY_CRAWL_FIRST_DELAY_MS);
    this.intervalTimer = setInterval(() => {
      if (!this.pass) {
        this.pass = this.runPass();
      }
    }, MEMORY_CRAWL_INTERVAL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.firstTimer) {
      clearTimeout(this.firstTimer);
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
    }
    await this.pass;
  }

  private async runPass(): Promise<void> {
    try {
      for (const entry of this.orgs.list()) {
        if (entry.role === 'relay') {
          continue;
        }
        try {
          await this.crawlOrg(entry.orgId);
        } catch (err) {
          this.log.warn({ orgId: entry.orgId, err: errorMessage(err) }, 'memory crawl org failed');
        }
      }
    } finally {
      this.pass = undefined;
    }
  }

  async runNow(
    orgId: string,
    onAgentDone?: (row: MemoryPassAgentRow) => void,
    onPassStart?: (total: number) => void,
  ): Promise<MemoryPassResult> {
    if (this.pass) {
      await this.pass;
      return await this.lastPassResultOf(orgId);
    }
    this.log.info({ orgId, triggered: 'manual' }, 'memory crawl pass started');
    const run = this.crawlOrgPass(orgId, onAgentDone, onPassStart).then((result) => {
      this.log.info({ orgId, summary: result.summary }, 'memory crawl pass finished');
      return result;
    });
    this.pass = run.then(
      () => undefined,
      () => undefined,
    );
    return run.finally(() => {
      this.pass = undefined;
    });
  }

  async crawledAgentIds(orgId: string): Promise<string[]> {
    return (await this.crawlAgentsOf(orgId)).map((agent) => agent.id);
  }

  private async lastPassResultOf(orgId: string): Promise<MemoryPassResult> {
    const info = await this.settings.crawlInfo(orgId);
    return {
      at: info?.lastCrawlAt ?? new Date().toISOString(),
      summary: info?.lastCrawlSummary ?? '',
      agents: [],
    };
  }

  private async crawlOrg(orgId: string): Promise<void> {
    if (!(await crawlDue(this.settings, orgId, Date.now()))) {
      return;
    }
    this.log.info({ orgId }, 'memory crawl pass started');
    const result = await this.crawlOrgPass(orgId);
    this.log.info({ orgId, summary: result.summary }, 'memory crawl pass finished');
  }

  private async crawlOrgPass(
    orgId: string,
    onAgentDone?: (row: MemoryPassAgentRow) => void,
    onPassStart?: (total: number) => void,
  ): Promise<MemoryPassResult> {
    const session = await this.provider.openOrg(orgId);
    const nowMs = Date.now();
    const gate = this.modelGateFactory?.forOrg(orgId);
    const catalog = new ModelCatalog(orgId, this.useCases.providers, this.useCases.models);
    await catalog.refresh();
    const reflect = await reflectUseCaseOf(this.useCases, orgId, session, gate, catalog);
    const promote = await promoteUseCaseOf(this.useCases, orgId, gate, catalog);
    const consolidate = await consolidateUseCaseOf(
      this.useCases,
      orgId,
      session,
      { gate },
      catalog,
    );
    const totals = { agents: 0, threads: 0, facts: 0, reflections: 0, promotions: 0 };
    try {
      const removed = await purgeExpiredArchivedFacts(this.useCases.transactions, orgId, nowMs);
      if (removed > 0) {
        this.log.info({ orgId, removed }, 'memory archived facts purged');
      }
    } catch (err) {
      this.log.warn({ orgId, err: errorMessage(err) }, 'memory archived purge failed');
    }
    await purgeOrgExpiredRetrievals({
      transactions: this.useCases.transactions,
      agents: this.agents,
      orgId,
      nowMs,
      log: this.log,
    });
    const agents = await this.crawlAgentsOf(orgId);
    onPassStart?.(agents.length);
    const rows: MemoryPassAgentRow[] = [];
    const emit = (row: MemoryPassAgentRow) => {
      rows.push(row);
      onAgentDone?.(row);
    };
    for (const agent of agents) {
      totals.agents += 1;
      try {
        const delta = await this.crawlAgent(orgId, {
          agent,
          consolidate,
          reflect,
          promote,
          nowMs,
        });
        totals.threads += delta.threads;
        totals.facts += delta.facts;
        totals.reflections += delta.reflections;
        totals.promotions += delta.promotions;
        emit({ agentId: agent.id, agentName: agent.name, status: 'done', ...delta });
      } catch (err) {
        this.log.warn(
          { orgId, agentName: agent.name, err: errorMessage(err) },
          'memory crawl agent failed',
        );
        emit({
          agentId: agent.id,
          agentName: agent.name,
          status: 'failed',
          threads: 0,
          facts: 0,
          reflections: 0,
          promotions: 0,
          error: errorMessage(err),
        });
      }
    }
    await backfillMissingEmbeddings({
      agents: this.agents,
      semantic: this.semantic,
      orgId,
      log: this.log,
    });
    const summary = summaryOf(totals);
    const at = new Date(nowMs).toISOString();
    await this.settings.saveCrawlInfo(orgId, { lastCrawlAt: at, lastCrawlSummary: summary });
    return { at, summary, agents: rows };
  }

  private async crawlAgent(
    orgId: string,
    input: {
      agent: AgentRecord;
      consolidate: ConsolidateThreadUseCase;
      reflect: ReflectThreadUseCase;
      promote: PromoteFactsUseCase;
      nowMs: number;
    },
  ): Promise<AgentCrawlDelta> {
    const agentName = input.agent.name;
    const before = await this.beforeOf(orgId, input.agent);
    let threads = 0;
    for (const thread of before.threads) {
      if (thread.runId === undefined) {
        continue;
      }
      await input.consolidate.execute(orgId, thread.threadId, thread.runId);
      const session = await this.provider.openOrg(orgId);
      const after = await findConsolidationCursor(
        kyselyExecutorFor(orgId, session),
        orgId,
        agentName,
        thread.threadId,
      );
      if (
        cursorMoved(
          thread.cursor === undefined
            ? undefined
            : { lastRunId: thread.cursor.lastRunId, lastSeq: thread.cursor.lastSeq },
          after === undefined ? undefined : { lastRunId: after.lastRunId, lastSeq: after.lastSeq },
        )
      ) {
        threads += 1;
      }
    }
    await input.reflect.execute(orgId, input.agent, input.nowMs);
    await input.promote.execute(orgId, input.agent);
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const after = {
      facts: await countFacts(executor, orgId, agentName),
      promotions: await countPromotions(executor, orgId, agentName),
      reflected: await findReflectedAt(executor, orgId, agentName),
    };
    return {
      threads,
      facts: Math.max(0, after.facts - before.facts),
      reflections: after.reflected !== before.reflected ? 1 : 0,
      promotions: Math.max(0, after.promotions - before.promotions),
    };
  }

  private async beforeOf(orgId: string, agent: AgentRecord) {
    const session = await this.provider.openOrg(orgId);
    const executor = kyselyExecutorFor(orgId, session);
    const agentName = agent.name;
    const threadIds = await recentThreadIdsOf(executor, orgId, agent.id);
    const threads: Array<{
      threadId: string;
      runId: string | undefined;
      cursor: { lastRunId: string; lastSeq: number } | undefined;
    }> = [];
    for (const threadId of threadIds) {
      const cursor = await findConsolidationCursor(executor, orgId, agentName, threadId);
      threads.push({
        threadId,
        runId: await latestRunIdOf(executor, orgId, threadId),
        cursor:
          cursor === undefined
            ? undefined
            : { lastRunId: cursor.lastRunId, lastSeq: cursor.lastSeq },
      });
    }
    return {
      facts: await countFacts(executor, orgId, agentName),
      promotions: await countPromotions(executor, orgId, agentName),
      reflected: await findReflectedAt(executor, orgId, agentName),
      threads,
    };
  }

  private async crawlAgentsOf(orgId: string): Promise<AgentRecord[]> {
    return (await this.agents.list(orgId)).filter((agent) => {
      if (agent.level === 'delegate') {
        return false;
      }
      if (!packsFromConfig(agent.config)['semantic-memory']) {
        return false;
      }
      return parseMemoryPolicy(agent.config.memoryPolicyJson)?.consolidate === true;
    });
  }
}

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));
