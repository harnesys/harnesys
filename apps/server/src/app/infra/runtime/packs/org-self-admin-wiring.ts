import type { PackRegistration, ToolDefinition } from 'harnesys';
import type { AgentChangeRevertService } from '../../../application/agents/agent-change-revert.service.ts';
import { AgentChangeSetService } from '../../../application/agents/agent-change-set.service.ts';
import type { ListAgentChangesUseCase } from '../../../application/agents/list-agent-changes.use-case.ts';
import type { ApprovalRequester } from '../../../application/approvals/approval-request.service.ts';
import { CreateModePresetUseCase } from '../../../application/mode-presets/create-mode-preset.use-case.ts';
import { DeleteModePresetUseCase } from '../../../application/mode-presets/delete-mode-preset.use-case.ts';
import { ListModePresetsUseCase } from '../../../application/mode-presets/list-mode-presets.use-case.ts';
import { UpdateModePresetUseCase } from '../../../application/mode-presets/update-mode-preset.use-case.ts';
import { runModeOf } from '../../../application/threads/thread.helpers.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import type { AgentCapabilitySnapshot } from '../../../domain/agent/agent-change-gate.ts';
import type { AgentChangeStorePort } from '../../../domain/agent/agent-change-store.port.ts';
import type { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { ApprovalStorePort } from '../../../domain/approval/approval-store.port.ts';
import type { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import type { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import type { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import type { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { agentCapabilitySnapshotOf } from './agent-capability-snapshot.ts';
import { ToolPackResolverAdapter } from './org-agent-tools-packs.ts';
import type { OrgAgentsSelfAdminDeps } from './org-agents-catalog.port.ts';

export interface SelfAdminWiringDeps {
  orgId: string;
  agents: AgentRegistryPort;
  actors?: ActorDirectoryPort;
  modes?: ModePresetRegistryPort;
  transactions?: OrgTransactionPort;
  agentChangeStore?: AgentChangeStorePort;
  approvalRequests?: ApprovalRequester;
  approvals?: ApprovalStorePort;
  orgAudit?: OrgAudit;
  agentChangeRevert?: AgentChangeRevertService;
  agentChangeList?: ListAgentChangesUseCase;
  threads?: ThreadRepositoryPort;
  writes: { kind: 'local' | 'unavailable' };
  baseRegistry?: () => Map<string, ToolDefinition>;
}

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`agent change-set runtime is missing: ${label}`);
  }
  return value;
}

export function selfAdminDepsOf(
  deps: SelfAdminWiringDeps,
  packRegistryBox: { registrations: PackRegistration[] },
): OrgAgentsSelfAdminDeps | undefined {
  if (deps.writes.kind !== 'local') {
    return undefined;
  }
  const { agents } = deps;
  const actors = required(deps.actors, 'actors');
  const modes = required(deps.modes, 'modes');
  const transactions = required(deps.transactions, 'transactions');
  const agentChangeStore = required(deps.agentChangeStore, 'agent change store');
  const approvalRequests = required(deps.approvalRequests, 'approval requester');
  const approvals = required(deps.approvals, 'approval store');
  const orgAudit = required(deps.orgAudit, 'org audit');
  const agentChangeRevert = required(deps.agentChangeRevert, 'agent change revert service');
  const agentChangeList = required(deps.agentChangeList, 'agent change list use case');
  const baseRegistry = deps.baseRegistry ?? (() => new Map<string, ToolDefinition>());
  const packRegistrations = () => packRegistryBox.registrations;
  const snapshotOf = (agent: AgentRecord): Promise<AgentCapabilitySnapshot> =>
    agentCapabilitySnapshotOf({ orgId: deps.orgId, modes, packRegistrations, baseRegistry }, agent);
  const threads = deps.threads;
  const threadRunMode =
    threads === undefined
      ? undefined
      : async (orgId: string, threadId: string): Promise<string | null> => {
          const thread = await threads.findById(orgId, threadId);
          return thread === undefined ? null : (runModeOf(thread) ?? null);
        };
  const changes = new AgentChangeSetService({
    orgId: deps.orgId,
    agents,
    changes: agentChangeStore,
    approvals: approvalRequests,
    cancelApproval: async (orgId, approvalId) => {
      await approvals.cancel(orgId, approvalId);
    },
    actors,
    modes,
    audit: orgAudit,
    transactions,
    toolPacks: new ToolPackResolverAdapter({ packRegistrations, baseRegistry }),
    snapshotOf,
    ...(threadRunMode === undefined ? {} : { threadRunMode }),
  });
  return {
    changes,
    revert: agentChangeRevert,
    listChanges: agentChangeList,
    store: agentChangeStore,
    snapshotOf,
    actors,
    modes,
    audit: orgAudit,
    listModePresets: new ListModePresetsUseCase(modes),
    createModePreset: new CreateModePresetUseCase(modes),
    updateModePreset: new UpdateModePresetUseCase(modes),
    deleteModePreset: new DeleteModePresetUseCase(modes),
  };
}
