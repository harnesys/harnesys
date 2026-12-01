import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { MemoryPassAgentRow, MemoryPassResult } from '@harnesys/contracts';
import { DEFAULT_PROMOTE_TRIAGE_RUBRIC, parseMemoryPolicy } from '@harnesys/contracts';
import { CONSOLE_LOGGER, type ModelQuotaPort } from 'harnesys';
import { ConsolidateThreadUseCase } from '../../application/use-cases/memory/consolidate-thread.use-case.ts';
import { PromoteFactsUseCase } from '../../application/use-cases/memory/promote-facts.use-case.ts';
import { findDecisionModelCoords } from '../../application/use-cases/memory/promote-triage.ts';
import { ReflectThreadUseCase } from '../../application/use-cases/memory/reflect-thread.use-case.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MemoryCrawlerPort } from '../../domain/agent/memory-crawler.port.ts';
import { StudioEmbeddings } from '../../domain/knowledge/embeddings.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { resolveProviderApiKey } from '../../domain/secret/provider-api-key.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import {
  type OrgSqliteHandle,
  openOrgSqlite,
  withOrgSqlite,
  withOrgSqliteAsync,
} from '../org-sqlite/org-sqlite-session.ts';
import { packsFromConfig } from '../runtime/agent-definition.mapper.ts';
import { OrgEpisodicPort } from '../runtime/packs/org-episodic.port.ts';
import { ImmediateRunEventStore } from './immediate-run-events.ts';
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
import { OrgMemoryConsolidationStore } from './org-memory-consolidation.store.ts';
import { OrgMemoryReflectStore } from './org-memory-reflect.store.ts';
import {
  decisionModelIdOf,
  embedModelIdOf,
  memoryCrawlRecord,
  saveMemoryCrawlRecord,
  triageRubricOf,
} from './org-memory-settings.store.ts';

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
  private firstTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private pass: Promise<void> | undefined;

  constructor(
    private readonly orgs: OrgMachineStore,
    private readonly layout: HostFsLayoutPort,
    private readonly agents: AgentRegistryPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly modelQuotaFactory: ModelQuotaFactoryPort,
    logger: Logger,
  ) {
    super();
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
      return this.lastPassResultOf(orgId);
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

  crawledAgentIds(orgId: string): string[] {
    return this.crawlAgentsOf(orgId).map((agent) => agent.id);
  }

  private lastPassResultOf(orgId: string): MemoryPassResult {
    const info = withOrgSqlite(this.layout, orgId, (db) => memoryCrawlRecord(db, orgId));
    return {
      at: info?.lastCrawlAt ?? new Date().toISOString(),
      summary: info?.lastCrawlSummary ?? '',
      agents: [],
    };
  }

  private async crawlOrg(orgId: string): Promise<void> {
    if (!crawlDue(orgId, this.layout, Date.now())) {
      return;
    }
    this.log.info({ orgId }, 'memory crawl pass started');
    const result = await this.crawlOrgPass(orgId);
    this.log.info({ orgId, summary: result.summary }, 'memory crawl pass finished');
  }

  private crawlOrgPass(
    orgId: string,
    onAgentDone?: (row: MemoryPassAgentRow) => void,
    onPassStart?: (total: number) => void,
  ): Promise<MemoryPassResult> {
    const session = openOrgSqlite(this.layout, orgId);
    return withOrgSqliteAsync(this.layout, orgId, async (db) => {
      const nowMs = Date.now();
      const quota = this.modelQuotaFactory?.forOrg(orgId);
      const reflect = this.reflectOf(orgId, session, quota);
      const promote = new PromoteFactsUseCase({
        db,
        agents: this.agents,
        logger: CONSOLE_LOGGER,
        triageRubric: triageRubricOf(db, orgId) ?? DEFAULT_PROMOTE_TRIAGE_RUBRIC,
        models: createOrgModelsPort(orgId, this.providers, this.models, this.secrets),
        ...(quota ? { quota } : {}),
        decisionCoords: () =>
          findDecisionModelCoords({
            orgId,
            providers: this.providers,
            models: this.models,
            decisionModelId: decisionModelIdOf(db, orgId),
          }),
      });
      const consolidate = this.consolidateOf(orgId, session, reflect, promote, quota);
      const totals = { agents: 0, threads: 0, facts: 0, reflections: 0, promotions: 0 };
      const agents = this.crawlAgentsOf(orgId);
      onPassStart?.(agents.length);
      const rows: MemoryPassAgentRow[] = [];
      const emit = (row: MemoryPassAgentRow) => {
        rows.push(row);
        onAgentDone?.(row);
      };
      for (const agent of agents) {
        totals.agents += 1;
        try {
          const delta = await this.crawlAgent(orgId, session, {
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
      saveMemoryCrawlRecord(db, orgId, { lastCrawlAt: at, lastCrawlSummary: summary });
      return { at, summary, agents: rows };
    });
  }

  private async crawlAgent(
    orgId: string,
    session: OrgSqliteHandle,
    input: {
      agent: AgentRecord;
      consolidate: ConsolidateThreadUseCase;
      reflect: ReflectThreadUseCase;
      promote: PromoteFactsUseCase;
      nowMs: number;
    },
  ): Promise<AgentCrawlDelta> {
    const agentName = input.agent.name;
    const factsBefore = countFacts(session.db, orgId, agentName);
    const promotionsBefore = countPromotions(session.db, orgId, agentName);
    const reflects = new OrgMemoryReflectStore(session.db);
    const reflectedBefore = reflects.find(orgId, agentName);
    const cursors = new OrgMemoryConsolidationStore(session.db);
    let threads = 0;
    for (const thread of recentThreadsOf(session.db, orgId, input.agent.id)) {
      const runId = latestRunIdOf(session.db, thread.id);
      if (runId === undefined) {
        continue;
      }
      const before = cursors.find(orgId, agentName, thread.id);
      await input.consolidate.execute(orgId, thread.id, runId);
      if (cursorMoved(before, cursors.find(orgId, agentName, thread.id))) {
        threads += 1;
      }
    }
    await input.reflect.execute(orgId, input.agent, input.nowMs);
    await input.promote.execute(orgId, input.agent);
    return {
      threads,
      facts: Math.max(0, countFacts(session.db, orgId, agentName) - factsBefore),
      reflections: reflects.find(orgId, agentName) !== reflectedBefore ? 1 : 0,
      promotions: Math.max(0, countPromotions(session.db, orgId, agentName) - promotionsBefore),
    };
  }

  private crawlAgentsOf(orgId: string): AgentRecord[] {
    return this.agents.list(orgId).filter((agent) => {
      if (agent.level === 'delegate') {
        return false;
      }
      if (!packsFromConfig(agent.config)['semantic-memory']) {
        return false;
      }
      return parseMemoryPolicy(agent.config.memoryPolicyJson)?.consolidate !== false;
    });
  }

  private consolidateOf(
    orgId: string,
    session: OrgSqliteHandle,
    reflect: ReflectThreadUseCase,
    promote: PromoteFactsUseCase,
    quota: ModelQuotaPort | undefined,
  ): ConsolidateThreadUseCase {
    return new ConsolidateThreadUseCase({
      db: session.db,
      models: createOrgModelsPort(orgId, this.providers, this.models, this.secrets),
      events: new ImmediateRunEventStore(session.db, session.kysely),
      agents: this.agents,
      logger: CONSOLE_LOGGER,
      ...(quota ? { quota } : {}),
      embeddings: this.embeddingsOf(orgId, session),
      agentModelCoords: (agent: AgentRecord) => this.coordsOf(orgId, agent.modelId),
      consolidateModelCoords: (modelId: string) => this.coordsOf(orgId, modelId),
      reflect,
      promote,
    });
  }

  private reflectOf(
    orgId: string,
    session: OrgSqliteHandle,
    quota: ModelQuotaPort | undefined,
  ): ReflectThreadUseCase {
    return new ReflectThreadUseCase({
      db: session.db,
      models: createOrgModelsPort(orgId, this.providers, this.models, this.secrets),
      events: new ImmediateRunEventStore(session.db, session.kysely),
      logger: CONSOLE_LOGGER,
      ...(quota ? { quota } : {}),
      embeddings: this.embeddingsOf(orgId, session),
      episodic: new OrgEpisodicPort(session.db),
      agentModelCoords: (agent: AgentRecord) => this.coordsOf(orgId, agent.modelId),
      consolidateModelCoords: (modelId: string) => this.coordsOf(orgId, modelId),
    });
  }

  private embeddingsOf(orgId: string, session: OrgSqliteHandle): StudioEmbeddings {
    const embedModelId = embedModelIdOf(session.db, orgId);
    return new StudioEmbeddings({
      providers: this.providers,
      models: this.models,
      orgId,
      modelRef: embedModelId ? this.coordsOf(orgId, embedModelId) : undefined,
      resolveApiKey: (provider) =>
        resolveProviderApiKey(this.secrets, orgId, provider.id, provider.apiKey),
    });
  }

  private coordsOf(
    orgId: string,
    modelId: string,
  ): { provider: string; model: string } | undefined {
    const model = this.models.findById(orgId, modelId);
    const provider = model ? this.providers.findById(orgId, model.providerId) : undefined;
    return model && provider ? { provider: provider.name, model: model.name } : undefined;
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
