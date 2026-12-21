import { OrgMemorySettingsPort } from '../../../domain/agent/agent-memory.port.ts';
import {
  type LlmModel,
  type LlmModelInsert,
  type LlmModelPatch,
  LlmModelPort,
  type LlmProvider,
  type LlmProviderInsert,
  type LlmProviderPatch,
  LlmProviderPort,
} from '../../../domain/provider/llm-provider.port.ts';

const STUB_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export class StubProviders extends LlmProviderPort {
  private readonly records = new Map<string, LlmProvider>();
  private sequence = 0;

  add(
    orgId: string,
    input: { name: string; driver: string; enabled?: boolean; id?: string },
  ): LlmProvider {
    this.sequence += 1;
    const record: LlmProvider = {
      id: input.id ?? `provider-${this.sequence}`,
      orgId,
      name: input.name,
      driver: input.driver,
      apiUrl: null,
      apiKey: null,
      headers: {},
      enabled: input.enabled ?? true,
      maxConcurrent: null,
      rateLimits: null,
      createdAt: STUB_TIMESTAMP,
      updatedAt: STUB_TIMESTAMP,
    };
    this.records.set(`${orgId}:${record.id}`, record);
    return record;
  }

  override async list(orgId: string): Promise<LlmProvider[]> {
    return [...this.records.values()].filter((record) => record.orgId === orgId);
  }

  override async findById(orgId: string, id: string): Promise<LlmProvider | undefined> {
    return this.records.get(`${orgId}:${id}`);
  }

  override async findByName(orgId: string, name: string): Promise<LlmProvider | undefined> {
    return [...this.records.values()].find(
      (record) => record.orgId === orgId && record.name === name,
    );
  }

  override async insert(rec: LlmProviderInsert): Promise<LlmProvider> {
    this.records.set(`${rec.orgId}:${rec.id}`, rec);
    return rec;
  }

  override async update(orgId: string, id: string, patch: LlmProviderPatch): Promise<LlmProvider> {
    const current = this.records.get(`${orgId}:${id}`);
    if (current === undefined) {
      throw new Error(`provider not found: ${id}`);
    }
    const next = { ...current, ...patch, updatedAt: STUB_TIMESTAMP } as LlmProvider;
    this.records.set(`${orgId}:${id}`, next);
    return next;
  }

  override async delete(orgId: string, id: string): Promise<void> {
    this.records.delete(`${orgId}:${id}`);
  }
}

export class StubModels extends LlmModelPort {
  private readonly records = new Map<string, { orgId: string; model: LlmModel }>();
  private sequence = 0;

  add(
    orgId: string,
    input: { providerId: string; name: string; kind?: string; id?: string },
  ): LlmModel {
    this.sequence += 1;
    const model: LlmModel = {
      id: input.id ?? `model-${this.sequence}`,
      providerId: input.providerId,
      name: input.name,
      kind: input.kind ?? 'chat',
      metadata: {},
      createdAt: STUB_TIMESTAMP,
      updatedAt: STUB_TIMESTAMP,
    };
    this.records.set(`${orgId}:${model.id}`, { orgId, model });
    return model;
  }

  override async listByProvider(orgId: string, providerId: string): Promise<LlmModel[]> {
    return [...this.records.values()]
      .filter((entry) => entry.orgId === orgId && entry.model.providerId === providerId)
      .map((entry) => entry.model);
  }

  override async findById(orgId: string, id: string): Promise<LlmModel | undefined> {
    return this.records.get(`${orgId}:${id}`)?.model;
  }

  override async findByProviderAndName(
    orgId: string,
    providerId: string,
    name: string,
  ): Promise<LlmModel | undefined> {
    return [...this.records.values()].find(
      (entry) =>
        entry.orgId === orgId && entry.model.providerId === providerId && entry.model.name === name,
    )?.model;
  }

  override async insert(orgId: string, rec: LlmModelInsert): Promise<LlmModel> {
    this.records.set(`${orgId}:${rec.id}`, { orgId, model: rec });
    return rec;
  }

  override async update(orgId: string, id: string, patch: LlmModelPatch): Promise<LlmModel> {
    const current = this.records.get(`${orgId}:${id}`);
    if (current === undefined) {
      throw new Error(`model not found: ${id}`);
    }
    const model = { ...current.model, ...patch, updatedAt: STUB_TIMESTAMP } as LlmModel;
    this.records.set(`${orgId}:${id}`, { orgId, model });
    return model;
  }

  override async delete(orgId: string, id: string): Promise<void> {
    this.records.delete(`${orgId}:${id}`);
  }
}

export class StubMemorySettings extends OrgMemorySettingsPort {
  private readonly embedModels = new Map<string, string>();
  private readonly decisionModels = new Map<string, string>();
  private readonly rubrics = new Map<string, string>();
  private readonly crawls = new Map<
    string,
    { lastCrawlAt: string | null; lastCrawlSummary: string | null }
  >();

  override async embedModelId(orgId: string): Promise<string | undefined> {
    return this.embedModels.get(orgId);
  }

  override async setEmbedModelId(orgId: string, modelId: string | null): Promise<void> {
    if (modelId === null) {
      this.embedModels.delete(orgId);
      return;
    }
    this.embedModels.set(orgId, modelId);
  }

  override async decisionModelId(orgId: string): Promise<string | undefined> {
    return this.decisionModels.get(orgId);
  }

  override async setDecisionModelId(orgId: string, modelId: string | null): Promise<void> {
    if (modelId === null) {
      this.decisionModels.delete(orgId);
      return;
    }
    this.decisionModels.set(orgId, modelId);
  }

  override async triageRubric(orgId: string): Promise<string | undefined> {
    return this.rubrics.get(orgId);
  }

  override async setTriageRubric(orgId: string, rubric: string | null): Promise<void> {
    if (rubric === null) {
      this.rubrics.delete(orgId);
      return;
    }
    this.rubrics.set(orgId, rubric);
  }

  override async crawlInfo(
    orgId: string,
  ): Promise<{ lastCrawlAt: string | null; lastCrawlSummary: string | null } | undefined> {
    return this.crawls.get(orgId);
  }

  override async saveCrawlInfo(
    orgId: string,
    info: { lastCrawlAt: string | null; lastCrawlSummary: string | null },
  ): Promise<void> {
    this.crawls.set(orgId, info);
  }
}
