import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import {
  createMemoryActorDirectory,
  type MemoryActorStore,
  NullActorLogger,
} from '../actors/actor-directory.fixture.ts';
import { AgentDeletionService } from '../agents/agent-deletion.service.ts';
import { CreateAgentUseCase } from '../agents/create-agent.use-case.ts';
import { DepartmentLeadRepair } from '../departments/department-lead-repair.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { CreateIssueBoardUseCase } from '../issues/create-issue-board.use-case.ts';
import { SaveBoardRuleUseCase } from '../issues/save-board-rule.use-case.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import { MemoryThreadMembers, MemoryThreads } from '../threads/thread.fakes.ts';
import { ThreadAudienceResolver } from '../threads/thread-audience.resolver.ts';
import { fakeThreadAutomations } from '../threads/thread-automation.fakes.ts';
import { stubThreadBroadcastNotifier } from '../threads/thread-broadcast.fakes.ts';
import { ThreadDepartureService } from '../threads/thread-departure.service.ts';
import {
  agentDetail,
  CODER_BODY,
  LEAD_BODY,
  REVIEWER_BODY,
  TEAM_BODY,
  teamDetail,
} from './create-team-from-preset.fixtures.ts';
import {
  ImmediateTransactions,
  UnusedMemberships,
  UnusedNotifications,
} from './create-team-from-preset.stubs.ts';
import {
  FakeAgents,
  FakeModels,
  FakeModePresets,
  FakePresetCatalog,
  FakeProfiles,
} from './create-team-from-preset.use-case.fakes.ts';
import { CreateTeamFromPresetUseCase } from './create-team-from-preset.use-case.ts';
import {
  FakeBoards,
  FakeEvents,
  FakeLabels,
} from './create-team-from-preset.use-case.work-fakes.ts';

class NullNotificationEvents extends NotificationEventsPort {
  subscribe(): () => void {
    return () => {};
  }

  emit(): void {}
}

class NullNotificationDeliveryEnqueuer extends NotificationDeliveryEnqueuerPort {
  override async enqueue(): Promise<void> {}
}

export const ORG_ID = crypto.randomUUID();

export function principalFor(role: keyof typeof ROLE_PRESETS): UserPrincipal {
  return {
    kind: 'user',
    userId: `${role}-user`,
    orgId: ORG_ID,
    capabilities: [...ROLE_PRESETS[role]],
  };
}

export const OPERATOR = principalFor('operator');
export const VIEWER = principalFor('viewer');

export const BODY = {
  presetId: 'harnesys/dev-team',
  name: 'Alpha Team',
};

export interface Harness {
  useCase: CreateTeamFromPresetUseCase;
  agents: FakeAgents;
  boards: FakeBoards;
  catalog: FakePresetCatalog;
  actors: MemoryActorStore;
}

export function defaultCatalog(): FakePresetCatalog {
  const catalog = new FakePresetCatalog();
  catalog.items.set('harnesys/lead', agentDetail('harnesys/lead', LEAD_BODY));
  catalog.items.set('harnesys/coder', agentDetail('harnesys/coder', CODER_BODY));
  catalog.items.set('harnesys/reviewer', agentDetail('harnesys/reviewer', REVIEWER_BODY));
  catalog.items.set('harnesys/dev-team', teamDetail('harnesys/dev-team', TEAM_BODY));
  return catalog;
}

export function buildHarness(options?: {
  models?: string[];
  failBoardInsert?: boolean;
  catalog?: FakePresetCatalog;
}): Harness {
  const agents = new FakeAgents();
  const profiles = new FakeProfiles();
  const models = new FakeModels(options?.models ?? ['model-a', 'model-b']);
  const settings = {
    get: () => ({ defaultModelId: 'model-a' }),
    load: async () => ({ defaultModelId: 'model-a' }),
  } as never;
  const providers = {
    findById: async () => ({ id: 'provider-1', name: 'provider-1', enabled: true }),
  } as never;
  const boards = new FakeBoards();
  boards.failInsert = options?.failBoardInsert ?? false;
  const catalog = options?.catalog ?? defaultCatalog();
  const memory = createMemoryActorDirectory(agents);
  for (const role of ['operator', 'admin', 'owner', 'viewer'] as const) {
    const member = principalFor(role);
    memory.users.items.set(member.userId, {
      id: member.userId,
      login: member.userId,
      name: member.userId,
      avatar: null,
      color: null,
      passwordHash: 'hash',
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    });
    memory.memberships.items.push({
      userId: member.userId,
      orgId: ORG_ID,
      capabilities: [...member.capabilities],
      updatedAt: new Date(0).toISOString(),
    });
  }
  const transactions = new ImmediateTransactions();
  const departments = stubDepartments();
  const unusedMemberships = new UnusedMemberships();
  const unusedNotifications = new NotificationService(
    new UnusedNotifications(),
    new NullNotificationEvents(),
    new NullActorLogger(),
    transactions,
    new NullNotificationDeliveryEnqueuer(),
  );
  const membershipService = new DepartmentMembershipService(
    departments,
    unusedMemberships,
    memory.actors,
    transactions,
    new DepartmentLeadRepair(
      departments,
      unusedMemberships,
      memory.actors,
      transactions,
      unusedNotifications,
    ),
  );
  const threadMembers = new MemoryThreadMembers();
  const threads = new MemoryThreads();
  const notifier = stubThreadBroadcastNotifier();
  const threadDepartures = new ThreadDepartureService(
    threads,
    threadMembers,
    memory.actors,
    new ThreadAudienceResolver(threads, threadMembers, new NullActorLogger()),
    notifier,
  );
  const useCase = new CreateTeamFromPresetUseCase(
    catalog,
    agents,
    memory.actors,
    boards,
    new CreateAgentUseCase(
      agents,
      departments,
      new FakeModePresets(),
      profiles,
      stubSources(),
      stubLayout(),
      stubMachineConfig(),
      memory.directory,
      memory.actors,
      membershipService,
      transactions,
      settings,
      models,
      providers,
    ),
    new CreateIssueBoardUseCase(boards, departments, new FakeEvents(), transactions),
    new SaveBoardRuleUseCase(
      boards,
      new FakeLabels(),
      agents,
      memory.actors,
      departments,
      profiles,
      new FakeEvents(),
    ),
    new AgentDeletionService(
      agents,
      memory.actors,
      threadMembers,
      threads,
      membershipService,
      transactions,
      { departActor: async () => ({ actorId: 'unused', issueIds: [] }) } as never,
      threadDepartures,
      fakeThreadAutomations(),
      {
        lifecycle: async () => ({
          activeByThread: async () => null,
          listActiveByAgent: async () => [],
          listActiveByThreads: async () => [],
          childrenByParent: async () => [],
        }),
      } as never,
    ),
    new NullActorLogger(),
  );
  return { useCase, agents, boards, catalog, actors: memory.actors };
}

function stubSources(): SourceRegistryPort {
  const port: Pick<SourceRegistryPort, 'findById'> = { findById: async () => null };
  return port as SourceRegistryPort;
}

function stubDepartments(): DepartmentRegistryPort {
  const port: Pick<DepartmentRegistryPort, 'findById'> = { findById: async () => undefined };
  return port as DepartmentRegistryPort;
}

function stubLayout(): HostFsLayoutPort {
  const port: Pick<HostFsLayoutPort, 'orgDataDir' | 'orgDir'> = {
    orgDataDir: (orgId) => `/data/orgs/${orgId}`,
    orgDir: (orgId) => `/orgs/${orgId}`,
  };
  return port as HostFsLayoutPort;
}

function stubMachineConfig(): MachineConfigPort {
  return new StubMachineConfig();
}

class StubMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'host-1', name: 'host', listen: '127.0.0.1:0', token: 'token' };
  }
  set(_host: HostConfig): void {}
}

export function withTeamBody(catalog: FakePresetCatalog, body: typeof TEAM_BODY): void {
  catalog.items.set('harnesys/dev-team', teamDetail('harnesys/dev-team', body));
}
