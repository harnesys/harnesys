import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { MemoryPassAgentRow, MemoryPassResult } from '@harnesys/contracts';
import { parseMemoryPolicy } from '@harnesys/contracts';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryCrawlerPort } from '../../domain/agent/memory-crawler.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { orgSqliteHandle, withOrgSqliteAsync } from '../org-sqlite/org-sqlite-session.ts';
import { packsFromConfig } from '../runtime/agent-definition.mapper.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import {
  countFacts,
  countPromotions,
  crawlDue,
  cursorMoved,
  latestRunIdOf,
  MEMORY_CRAWL_INTERVAL_MS,
  recentThreadsOf,
  summaryOf,
} from './memory-crawl-queries.ts';
import {
  consolidateUseCaseOf,
  type MemoryUseCaseDeps,
  promoteUseCaseOf,
  reflectUseCaseOf,
} from './memory-crawl-use-cases.ts';
import { OrgMemoryConsolidationStore } from './org-memory-consolidation.store.ts';
import { OrgMemoryReflectStore } from './org-memory-reflect.store.ts';
import { memoryCrawlRecord, saveMemoryCrawlRecord } from './org-memory-settings.store.ts';

const MEMORY_CRAWL_FIRST_DELAY_MS = 60_000;

interface AgentCrawlDelta {
  threads: number;
  facts: number;
  reflections: number;
  promotions: number;
}

@Injectable()
export class MemoryCrawler extends MemoryCrawlerPort implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private readonly useCases: MemoryUseCaseDeps;
  private firstTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private pass: Promise<void> | undefined;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly layout: HostFsLayoutPort,
    private readonly agents: AgentRegistryPort,
    providers: LlmProviderPort,
    models: LlmModelPort,
    secrets: SecretStorePort,
    private readonly modelQuotaFactory: ModelQuotaFactoryPort,
    transactions: OrgTransactionPort,
    private readonly promotions: AgentPromotionStorePort,
    logger: Logger,
  ) {
    super();
    this.useCases = {
      providers,
      models,
      secrets,
      agents: this.agents,
      transactions,
      promotions: this.promotions,
      layout: this.layout,
    };
    this.log = logger.child('memory-crawler');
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

  private lastPassResultOf(orgId: string): Promise<MemoryPassResult> {
    return withOrgSqliteAsync(this.layout, orgId, (db) => {
      const info = memoryCrawlRecord(db, orgId);
      return {
        at: info?.lastCrawlAt ?? new Date().toISOString(),
        summary: info?.lastCrawlSummary ?? '',
        agents: [],
      };
    });
  }

  private async crawlOrg(orgId: string): Promise<void> {
    if (!crawlDue(orgId, this.layout, Date.now())) {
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
    const session = await withOrgSqliteAsync(this.layout, orgId, () =>
      orgSqliteHandle(this.layout, orgId),
    );
    const nowMs = Date.now();
    const quota = this.modelQuotaFactory?.forOrg(orgId);
    const catalog = new ModelCatalog(orgId, this.useCases.providers, this.useCases.models);
    await catalog.refresh();
    const reflect = reflectUseCaseOf(this.useCases, orgId, session, quota, catalog);
    const promote = promoteUseCaseOf(this.useCases, orgId, session.db, quota, catalog);
    const consolidate = consolidateUseCaseOf(
      this.useCases,
      orgId,
      session,
      {
        reflect,
        promote,
        quota,
      },
      catalog,
    );
    const totals = { agents: 0, threads: 0, facts: 0, reflections: 0, promotions: 0 };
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
    const summary = summaryOf(totals);
    const at = new Date(nowMs).toISOString();
    await withOrgSqliteAsync(this.layout, orgId, (db) =>
      saveMemoryCrawlRecord(db, orgId, { lastCrawlAt: at, lastCrawlSummary: summary }),
    );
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
    const before = await withOrgSqliteAsync(this.layout, orgId, (db) => {
      const cursors = new OrgMemoryConsolidationStore(db);
      return {
        facts: countFacts(db, orgId, agentName),
        promotions: countPromotions(db, orgId, agentName),
        reflected: new OrgMemoryReflectStore(db).find(orgId, agentName),
        threads: recentThreadsOf(db, orgId, input.agent.id).map((thread) => ({
          threadId: thread.id,
          runId: latestRunIdOf(db, thread.id),
          cursor: cursors.find(orgId, agentName, thread.id),
        })),
      };
    });
    let threads = 0;
    for (const thread of before.threads) {
      if (thread.runId === undefined) {
        continue;
      }
      await input.consolidate.execute(orgId, thread.threadId, thread.runId);
      const moved = await withOrgSqliteAsync(this.layout, orgId, (db) =>
        cursorMoved(
          thread.cursor,
          new OrgMemoryConsolidationStore(db).find(orgId, agentName, thread.threadId),
        ),
      );
      if (moved) {
        threads += 1;
      }
    }
    await input.reflect.execute(orgId, input.agent, input.nowMs);
    await input.promote.execute(orgId, input.agent);
    const after = await withOrgSqliteAsync(this.layout, orgId, (db) => ({
      facts: countFacts(db, orgId, agentName),
      promotions: countPromotions(db, orgId, agentName),
      reflected: new OrgMemoryReflectStore(db).find(orgId, agentName),
    }));
    return {
      threads,
      facts: Math.max(0, after.facts - before.facts),
      reflections: after.reflected !== before.reflected ? 1 : 0,
      promotions: Math.max(0, after.promotions - before.promotions),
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
      return parseMemoryPolicy(agent.config.memoryPolicyJson)?.consolidate !== false;
    });
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
