import type { ActorRecord } from '../../domain/actor/actor.ts';
import { NotificationDeliveryEnqueuerPort } from '../../domain/notifications/notification-delivery-enqueuer.port.ts';
import { NotificationEventsPort } from '../../domain/notifications/notification-events.port.ts';
import {
  createMemoryActorDirectory,
  type MemoryActorStore,
  NullActorLogger,
} from '../actors/actor-directory.fixture.ts';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { CreateAgentUseCase } from '../agents/create-agent.use-case.ts';
import { CreateDepartmentUseCase } from '../departments/create-department.use-case.ts';
import { DepartmentLeadRepair } from '../departments/department-lead-repair.ts';
import {
  FakeDepartments,
  FakeMemberships,
  FakeNotifications,
} from '../departments/department-membership.fixture.ts';
import { DepartmentMembershipService } from '../departments/department-membership.service.ts';
import { CreateEscalationPolicyUseCase } from '../escalation/create-escalation-policy.use-case.ts';
import { EscalationPolicyService } from '../escalation/escalation-policy.service.ts';
import { CreateIssueBoardUseCase } from '../issues/create-issue-board.use-case.ts';
import { SaveBoardRuleUseCase } from '../issues/save-board-rule.use-case.ts';
import { NotificationService } from '../notifications/notification.service.ts';
import {
  FakePolicies,
  FakeRuns,
  SnapshotTransactions,
  snapshotState,
  stubLayout,
  stubLocalExecutor,
  stubMachineConfig,
  stubPackRegistry,
  stubSources,
} from './bootstrap-org-team.fakes.ts';
import { ORG_ID, OWNER_ACTOR_ID, PRESET } from './bootstrap-org-team.fixtures.ts';
import { BootstrapOrgTeamUseCase } from './bootstrap-org-team.use-case.ts';
import {
  FakeAgents,
  FakeModels,
  FakeModePresets,
  FakePresetCatalog,
  FakeProfiles,
} from './create-team-from-preset.use-case.fakes.ts';
import {
  FakeBoards,
  FakeEvents,
  FakeLabels,
} from './create-team-from-preset.use-case.work-fakes.ts';
import { TeamBootstrapExecutor } from './team-bootstrap-executor.service.ts';

class NullNotificationEvents extends NotificationEventsPort {
  subscribe(): () => void {
    return () => {};
  }

  emit(): void {}
}

class NullNotificationDeliveryEnqueuer extends NotificationDeliveryEnqueuerPort {
  override async enqueue(): Promise<void> {}
}

export interface BootstrapHarness {
  useCase: BootstrapOrgTeamUseCase;
  agents: FakeAgents;
  departments: FakeDepartments;
  memberships: FakeMemberships;
  boards: FakeBoards;
  policies: FakePolicies;
  runs: FakeRuns;
  actors: MemoryActorStore;
  directory: ActorDirectory;
  orgId: string;
}

export function buildBootstrapHarness(): BootstrapHarness {
  const agents = new FakeAgents();
  const departments = new FakeDepartments();
  const memberships = new FakeMemberships();
  const boards = new FakeBoards();
  const policies = new FakePolicies();
  const runs = new FakeRuns();
  const models = new FakeModels(['model-1', 'model-2']);
  const profiles = new FakeProfiles();
  const modePresets = new FakeModePresets();
  const catalog = presetCatalog();
  const memory = createMemoryActorDirectory(agents);
  memory.actors.rows.set(`${ORG_ID}:user:user-owner`, ownerActor());
  const transactions = new SnapshotTransactions();
  const notifications = new NotificationService(
    new FakeNotifications(),
    new NullNotificationEvents(),
    new NullActorLogger(),
    transactions,
    new NullNotificationDeliveryEnqueuer(),
  );
  const membershipService = new DepartmentMembershipService(
    departments,
    memberships,
    memory.actors,
    transactions,
    new DepartmentLeadRepair(departments, memberships, memory.actors, transactions, notifications),
  );
  const settings = {
    get: () => ({ defaultModelId: 'model-1' }),
    load: async () => ({ defaultModelId: 'model-1' }),
  } as never;
  const providers = {
    findById: async () => ({ id: 'provider-1', name: 'provider-1', enabled: true }),
  } as never;
  const createAgent = new CreateAgentUseCase(
    agents,
    departments,
    modePresets,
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
  );
  const createDepartment = new CreateDepartmentUseCase(
    departments,
    memberships,
    membershipService,
    memory.actors,
  );
  const createBoard = new CreateIssueBoardUseCase(
    boards,
    departments,
    new FakeEvents(),
    transactions,
  );
  const saveBoardRule = new SaveBoardRuleUseCase(
    boards,
    new FakeLabels(),
    agents,
    memory.actors,
    departments,
    profiles,
    new FakeEvents(),
  );
  const createPolicy = new CreateEscalationPolicyUseCase(
    new EscalationPolicyService(
      policies,
      departments,
      { findById: async () => undefined } as never,
      transactions,
      new NullActorLogger(),
    ),
  );
  const executor = new TeamBootstrapExecutor(
    createDepartment,
    createAgent,
    membershipService,
    memory.actors,
    createBoard,
    saveBoardRule,
    createPolicy,
  );
  const useCase = new BootstrapOrgTeamUseCase(
    catalog,
    agents,
    departments,
    memory.actors,
    stubSources(),
    runs,
    executor,
    transactions,
    stubPackRegistry(),
    stubLocalExecutor(),
  );
  transactions.capture = () =>
    snapshotState({
      agents,
      departments,
      memberships,
      boards,
      policies,
      runs,
      actors: memory.actors,
    });
  return {
    useCase,
    agents,
    departments,
    memberships,
    boards,
    policies,
    runs,
    actors: memory.actors,
    directory: memory.directory,
    orgId: ORG_ID,
  };
}

function presetCatalog(): FakePresetCatalog {
  const catalog = new FakePresetCatalog();
  catalog.items.set('local/lead', {
    kind: 'agent',
    id: 'local/lead',
    origin: 'user',
    version: '1.0.0',
    name: 'Preset Lead',
    tags: [],
    role: 'lead',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    body: PRESET,
  });
  return catalog;
}

function ownerActor(): ActorRecord {
  return {
    id: OWNER_ACTOR_ID,
    orgId: ORG_ID,
    kind: 'user',
    refId: 'user-owner',
    displayName: 'Owner',
    handle: 'owner',
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}
