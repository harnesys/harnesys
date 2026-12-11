import { expect, test } from 'bun:test';
import type { Logger } from '@harnesys/brix';
import type { OrgNodeIdentity, TaskEnvelope } from '@harnesys/contracts';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { directTransactions } from '../persistence/transaction/org-transaction.fixture.ts';
import { FakeLayout } from './work-executor.fixtures.ts';
import { executePlacedRun, type WorkExecutorDeps } from './work-executor.ts';

const ORG = 'org-1';
const RUN = '11111111-1111-4111-8111-111111111111';
const THREAD = '22222222-2222-4222-8222-222222222222';
const AGENT = '33333333-3333-4333-8333-333333333333';
const NODE = '44444444-4444-4444-8444-444444444444';

class ThrowingLayout extends FakeLayout {
  override orgDbPath(): string {
    throw new Error('sqlite-handle-opened');
  }
}

class PostgresProvider extends PersistenceProvider {
  readonly dialect = 'postgres' as const;

  async openOrg(): Promise<never> {
    throw new Error('pg-session-requested');
  }
}

class FakeAgents extends AgentRegistryPort {
  async list(): Promise<AgentRecord[]> {
    return [agentRecord()];
  }
  async findById(): Promise<AgentRecord> {
    return agentRecord();
  }
  async findByName(): Promise<AgentRecord> {
    return agentRecord();
  }
  async insert(): Promise<AgentRecord> {
    return agentRecord();
  }
  async update(_orgId: string, _id: string, _patch: AgentPatch): Promise<AgentRecord> {
    return agentRecord();
  }
  async delete(): Promise<void> {}
}

class FakeProviders extends LlmProviderPort {
  async list(): Promise<never[]> {
    return [];
  }
  async findById(): Promise<undefined> {
    return undefined;
  }
  async findByName(): Promise<undefined> {
    return undefined;
  }
  async insert(): Promise<never> {
    throw new Error('unused');
  }
  async update(): Promise<never> {
    throw new Error('unused');
  }
  async delete(): Promise<void> {}
}

class FakeModels extends LlmModelPort {
  async listByProvider(): Promise<never[]> {
    return [];
  }
  async findById(): Promise<undefined> {
    return undefined;
  }
  async findByProviderAndName(): Promise<undefined> {
    return undefined;
  }
  async insert(): Promise<never> {
    throw new Error('unused');
  }
  async update(): Promise<never> {
    throw new Error('unused');
  }
  async delete(): Promise<void> {}
}

class FakeSources extends SourceRegistryPort {
  async list(): Promise<never[]> {
    return [];
  }
  async findById(): Promise<null> {
    return null;
  }
  async findBySourceId(): Promise<null> {
    return null;
  }
  async findDefaultSource(): Promise<null> {
    return null;
  }

  async setDefaultSource(): Promise<void> {}
  async insert(): Promise<void> {}
  async updateVisibility(): Promise<void> {}
  async updateName(): Promise<void> {}
  async updateDistribution(): Promise<void> {}
  async updateVcs(): Promise<void> {}
  async updateAvailability(): Promise<void> {}
  async updateLspJson(): Promise<void> {}
  async updateFingerprint(): Promise<void> {}
  async remove(): Promise<void> {}
}

class FakeSourceLocation extends SourceLocationPort {
  async resolve(): Promise<never> {
    throw new Error('source location unused');
  }
}

class FakeMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: NODE, name: 'worker', listen: '127.0.0.1:0', token: '' };
  }
  set(): void {}
}

class FakeContainers extends WorkspaceContainerPort {
  async ensure(): Promise<never> {
    throw new Error('containers unused');
  }
  async release(): Promise<void> {}
  async reconcile(): Promise<void> {}
  async probe(): Promise<boolean> {
    return false;
  }
  async describe(): Promise<null> {
    return null;
  }
}

function agentRecord(): AgentRecord {
  return {
    id: AGENT,
    orgId: ORG,
    name: 'coder',
    role: 'coder',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: {},
    hooks: [],
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}

function identity(): OrgNodeIdentity {
  return {
    orgId: ORG,
    nodeId: NODE,
    nodeName: 'worker',
    role: 'worker',
    relayUrl: 'https://relay.example',
    token: 'token',
    ticketKey: 'key',
  };
}

function envelope(): TaskEnvelope {
  return {
    threadId: THREAD,
    runId: RUN,
    agentId: AGENT,
    secretNames: [],
    varNames: [],
    leaseEpoch: 1,
    expiresAt: '2030-01-01T00:00:00.000Z',
    inputText: 'hello',
    configRevision: 1,
    attachments: [],
  };
}

test('a placed run on Postgres opens the provider session before any SQLite handle', async () => {
  const logger: Logger = new RecordingLogger();
  const deps: WorkExecutorDeps = {
    agents: new FakeAgents(),
    providers: new FakeProviders(),
    models: new FakeModels(),
    sources: new FakeSources(),
    sourceLocation: new FakeSourceLocation(),
    layout: new ThrowingLayout(),
    persistence: new PostgresProvider(),
    transactions: directTransactions(),
    machineConfig: new FakeMachineConfig(),
    containers: new FakeContainers(),
    logger,
  };
  const failure = new Promise<string>((resolve) => {
    executePlacedRun(
      deps,
      {
        identity: identity(),
        envelope: envelope(),
        sendFrame: (payload) => {
          const frame = JSON.parse(payload) as {
            kind?: string;
            events?: Array<{ message?: string }>;
          };
          const message = frame.events?.[0]?.message;
          if (frame.kind === 'RUN_EVENT' && message !== undefined) {
            resolve(message);
          }
        },
      },
      () => {},
    );
  });
  expect(await failure).toContain('pg-session-requested');
});
