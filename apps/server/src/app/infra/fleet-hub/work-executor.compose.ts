import type { Logger } from '@harnesys/brix';
import type { OrgNodeIdentity, TaskEnvelope, TaskEnvelopeAttachment } from '@harnesys/contracts';
import {
  type AgentDefinition,
  type AgentsResolve,
  type Attachment,
  type CreateRuntimeOptions,
  type DirectoryPort,
  type InboxToolPort,
  type IssueTrackerPort,
  type LlmNoteProvider,
  type ModelsPort,
  type RuntimeHandle,
  type SessionEvent,
} from 'harnesys';
import { dashboardsToolsDeps } from '../../application/dashboards/dashboard-tools.holder.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  mergeShellAssignment,
  rawShellAssignment,
} from '../../domain/mode-presets/preset-shell-merge.ts';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { SourceSkillsPort } from '../../domain/skills/source-skills.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { toAgentDefinition } from '../runtime/agent-definition.mapper.ts';
import { composeRunSkills } from '../runtime/compose-run-skills.ts';
import { createDirectoryTeamCardNote } from '../runtime/directory-team-card.ts';
import { ModelCatalog } from '../runtime/model-catalog.ts';
import { type OrgPluginRuntimeSource, type OrgPluginWiring } from '../runtime/org-plugin-wiring.ts';
import { agentCatalogCreate } from '../runtime/packs/agent-catalog-create.ts';
import type { OrgKnowledgeDeps } from '../runtime/packs/org-knowledge.port.ts';
import { packToolsDeps } from '../runtime/packs/pack-tools-deps.ts';
import type { WireOrgPacksDeps } from '../runtime/packs/wire-org-packs.ts';
import type { prepareWorkerTarget } from './work-executor.util.ts';

export type CreatePlacedRuntime = (
  options: CreateRuntimeOptions,
) => Promise<Pick<RuntimeHandle, 'close' | 'session'>>;

export interface WorkExecutorDeps {
  agents: AgentRegistryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
  layout: HostFsLayoutPort;
  persistence: PersistenceProvider;
  transactions: OrgTransactionPort;
  machineConfig: MachineConfigPort;
  containers: WorkspaceContainerPort;
  logger: Logger;
  fileRules?: FileAccessRulePort;
  threads?: ThreadRepositoryPort;
  knowledge?: OrgKnowledgeDeps;
  fetchImpl?: (url: string | URL | Request, init?: RequestInit) => Promise<Response>;
  modelsPort?: ModelsPort;
  createRuntimeImpl?: CreatePlacedRuntime;
  plugins?: OrgPluginRuntimeSource;
  sourceSkills?: SourceSkillsPort;
  orgSettings?: OrgSettingsPort;
  issueTracker?: IssueTrackerPort;
  directory?: DirectoryPort;
  inbox?: InboxToolPort;
  modelQuotaFactory?: ModelQuotaFactoryPort;
}

export interface PlaceRunInput {
  identity: OrgNodeIdentity;
  envelope: TaskEnvelope;
  sendFrame: (payload: string) => void;
  persistEvents?: (events: SessionEvent[]) => void;
  fetchAttachments?: (metas: TaskEnvelopeAttachment[]) => Promise<Attachment[]>;
}

export type PlacedAskResume =
  | {
      action: 'respond';
      askId: string;
      payload: unknown;
      clientEventId?: string;
    }
  | {
      action: 'reject';
      askId: string;
      note?: string;
      clientEventId?: string;
    };

export interface PlaceRunHandle {
  cancel(): void;
  resumeAsk(resume: PlacedAskResume): Promise<void>;
}

export function placedWireDeps(
  deps: WorkExecutorDeps,
  orgId: string,
  catalog: ModelCatalog,
): WireOrgPacksDeps {
  const dashboards = dashboardsToolsDeps();
  return {
    orgId,
    agents: deps.agents,
    providers: deps.providers,
    models: deps.models,
    catalog,
    sources: deps.sources,
    persistence: deps.persistence,
    ...packToolsDeps(),
    ...(dashboards === undefined ? {} : { dashboards }),
    createAgent: agentCatalogCreate({
      orgId,
      agents: deps.agents,
      providers: deps.providers,
      models: deps.models,
    }),
    ...(deps.threads ? { threads: deps.threads } : {}),
    ...(deps.orgSettings ? { orgSettings: deps.orgSettings } : {}),
    ...(deps.knowledge ? { knowledge: deps.knowledge } : {}),
    ...(deps.plugins ? { plugins: deps.plugins } : {}),
    ...(deps.issueTracker ? { issueTracker: deps.issueTracker } : {}),
    ...(deps.directory ? { directory: deps.directory } : {}),
    ...(deps.inbox ? { inbox: deps.inbox } : {}),
  };
}

export function placedRunNotes(deps: WorkExecutorDeps, orgId: string): LlmNoteProvider[] {
  return deps.directory === undefined
    ? []
    : [
        createDirectoryTeamCardNote({
          orgId,
          directory: deps.directory,
          agents: deps.agents,
          ...(deps.inbox === undefined ? {} : { inbox: deps.inbox }),
        }),
      ];
}

export async function placedAgentsResolve(
  deps: WorkExecutorDeps,
  orgId: string,
): Promise<AgentsResolve> {
  const catalog = await ModelCatalog.load(orgId, deps.providers, deps.models);
  const rows = await deps.agents.list(orgId);
  const rowsById = new Map(rows.map((row) => [row.id, row] as const));
  return {
    refresh: async () => {
      await catalog.refresh();
      return placedAgentsResolve(deps, orgId);
    },
    resolve: (id: string) => {
      const row = rowsById.get(id);
      return row ? agentDefinitionOf(catalog, row) : undefined;
    },
    list: () =>
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        parentId: row.parentId,
      })),
  };
}

export function agentDefinitionOf(catalog: ModelCatalog, row: AgentRecord) {
  const lookup = catalog.lookup(row.modelId);
  return toAgentDefinition(row, lookup ?? { model: undefined, provider: undefined });
}

export function applyEnvelopeShellSpec(
  agentDef: AgentDefinition,
  agent: AgentRecord,
  envelope: TaskEnvelope,
): void {
  if (envelope.modeShellSpec === undefined || !agentDef.packs) {
    return;
  }
  const rawAgent = rawShellAssignment(agent.config);
  if (rawAgent === false) {
    return;
  }
  (agentDef.packs as Record<string, unknown>).shell = mergeShellAssignment(
    rawAgent,
    envelope.modeShellSpec,
  );
}

export async function runSkillsOf(
  deps: WorkExecutorDeps,
  plugin: OrgPluginWiring | undefined,
  orgId: string,
  prepared: Awaited<ReturnType<typeof prepareWorkerTarget>>,
) {
  let skills = plugin?.skills;
  if (plugin !== undefined && deps.sourceSkills !== undefined && deps.orgSettings !== undefined) {
    skills = await composeRunSkills({
      orgSkills: plugin.skills,
      discovery: deps.sourceSkills,
      sources: prepared.sourceRefs,
      autoLoad: deps.orgSettings.get(orgId).skillsSourceAutoLoad,
    });
  }
  return skills;
}
