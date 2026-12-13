import { ForbiddenException, Injectable } from '@harnesys/brix';
import type {
  CapacityEntry,
  CapacityMatrixResponse,
  CapacityScale,
  CapacityScopeKind,
} from '@harnesys/contracts';
import type { ModelConcurrencySnapshot } from 'harnesys';
import { type AgentRecord, maxConcurrentRunsOf } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { RunAdmissionUsage } from '../../domain/fleet/run-admission.port.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import { columnScopeId, isScopeFull } from '../../domain/fleet/run-capacity.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';

export interface CapacityMatrixRequest {
  orgId: string;
  principal: Principal;
}

@Injectable()
export class GetCapacityMatrixUseCase {
  constructor(
    private readonly settings: OrgSettingsPort,
    private readonly orgs: OrgMachineStore,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly admission: RunAdmissionPort,
    private readonly concurrency: ModelConcurrencyFactoryPort,
  ) {}

  async execute(request: CapacityMatrixRequest): Promise<CapacityMatrixResponse> {
    if (!authorize(request.principal, 'org.read', { orgId: request.orgId })) {
      throw new ForbiddenException('org.read capability is required');
    }
    const settings = await this.settings.load(request.orgId);
    const usage = await this.admission.usage(request.orgId);
    const snapshot = await this.concurrency.forOrg(request.orgId).snapshot();
    const boards = await this.boards.listByOrg(request.orgId);
    const agents = (await this.agents.list(request.orgId)).slice().sort(byName);
    const providerRows = (await this.providers.list(request.orgId)).slice().sort(byName);
    const providerModels = await Promise.all(
      providerRows.map(async (provider) => ({
        provider,
        models: await this.models.listByProvider(request.orgId, provider.id),
      })),
    );
    const orgName = this.orgs.get(request.orgId)?.name ?? request.orgId;
    return {
      items: [
        organizationEntry(request.orgId, orgName, usage, settings.maxConcurrentRuns),
        ...boards.flatMap((board) => boardEntries(board, usage)),
        ...agents.map((agent) => agentEntry(agent, usage)),
        ...providerModels.flatMap((row) => providerEntries(row.provider, row.models, snapshot)),
      ],
    };
  }
}

interface CapacityEntryInput {
  scale: CapacityScale;
  scopeKind: CapacityScopeKind;
  scopeId: string;
  scopeLabel: string;
  limit: number | null | undefined;
  usage: number;
  queued: number;
}

function capacityEntry(input: CapacityEntryInput): CapacityEntry {
  const limit = positiveInt(input.limit);
  return {
    scale: input.scale,
    scopeKind: input.scopeKind,
    scopeId: input.scopeId,
    scopeLabel: input.scopeLabel,
    limit,
    usage: input.usage,
    queued: input.queued,
    overLimit: isScopeFull(limit, input.usage),
    owner: { kind: input.scopeKind, id: input.scopeId, label: input.scopeLabel },
  };
}

function organizationEntry(
  orgId: string,
  orgName: string,
  usage: RunAdmissionUsage,
  limit: number | null,
): CapacityEntry {
  return capacityEntry({
    scale: 'runs',
    scopeKind: 'organization',
    scopeId: orgId,
    scopeLabel: orgName,
    limit,
    usage: usage.organization,
    queued: usage.queued,
  });
}

function boardEntries(board: IssueBoardRecord, usage: RunAdmissionUsage): CapacityEntry[] {
  return [
    capacityEntry({
      scale: 'runs',
      scopeKind: 'board',
      scopeId: board.id,
      scopeLabel: board.name,
      limit: board.maxConcurrentRuns,
      usage: usage.boards.get(board.id) ?? 0,
      queued: 0,
    }),
    ...board.statuses.map((status) =>
      columnEntry(board, status.key, status.label, status.maxConcurrentRuns, usage),
    ),
  ];
}

function columnEntry(
  board: IssueBoardRecord,
  statusKey: string,
  statusLabel: string,
  limit: number | null | undefined,
  usage: RunAdmissionUsage,
): CapacityEntry {
  const scopeId = columnScopeId(board.id, statusKey);
  return capacityEntry({
    scale: 'runs',
    scopeKind: 'column',
    scopeId,
    scopeLabel: `${board.name} / ${statusLabel}`,
    limit,
    usage: usage.columns.get(scopeId) ?? 0,
    queued: 0,
  });
}

function agentEntry(agent: AgentRecord, usage: RunAdmissionUsage): CapacityEntry {
  return capacityEntry({
    scale: 'runs',
    scopeKind: 'agent',
    scopeId: agent.id,
    scopeLabel: agent.name,
    limit: maxConcurrentRunsOf(agent.config),
    usage: usage.agents.get(agent.id) ?? 0,
    queued: 0,
  });
}

function providerEntries(
  provider: LlmProvider,
  models: LlmModel[],
  snapshot: ModelConcurrencySnapshot,
): CapacityEntry[] {
  const providerEntry = capacityEntry({
    scale: 'llm',
    scopeKind: 'provider',
    scopeId: provider.id,
    scopeLabel: provider.name,
    limit: provider.maxConcurrent,
    usage: snapshot.provider.get(provider.name) ?? 0,
    queued: 0,
  });
  const modelEntries = models
    .slice()
    .sort(byName)
    .map((model) => modelEntry(provider, model, snapshot));
  return [providerEntry, ...modelEntries];
}

function modelEntry(
  provider: LlmProvider,
  model: LlmModel,
  snapshot: ModelConcurrencySnapshot,
): CapacityEntry {
  return capacityEntry({
    scale: 'llm',
    scopeKind: 'model',
    scopeId: model.id,
    scopeLabel: `${provider.name} / ${model.name}`,
    limit: metadataConcurrency(model.metadata),
    usage: snapshot.model.get(`${provider.name}:${model.name}`) ?? 0,
    queued: 0,
  });
}

function positiveInt(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function metadataConcurrency(metadata: unknown): number | null {
  if (typeof metadata !== 'object' || metadata === null) {
    return null;
  }
  const value = (metadata as Record<string, unknown>).maxConcurrent;
  return typeof value === 'number' ? positiveInt(value) : null;
}

function byName(left: { name: string }, right: { name: string }): number {
  return left.name.localeCompare(right.name);
}
