import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { settleAgentChangeApproval } from '../../../application/approvals/agent-change-park.ts';
import type { ApprovalRecord } from '../../../domain/approval/approval.ts';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import type { TerminalSessionsPort } from '../../../domain/terminal/terminal-session.port.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from '../../org-sqlite/org-sqlite-session.ts';
import { agentsTable, runsTable, threadsTable } from '../../org-sqlite/schema/index.ts';
import { listQueuedThreadMessages } from '../../org-sqlite/thread-message-queue.store.ts';
import {
  sessionOfOrg,
  sessionProvider,
  transactionStoreOf,
} from '../../persistence/sqlite/persistence-session.fixture.ts';
import { CapabilityHosts } from '../capabilities/capability-hosts.ts';
import { LocalExecutorRuntimeTail } from '../local-executor-runtime-tail.ts';
import type { OrgRuntimeCache } from '../org-runtime-cache.ts';

const ORG = 'org-control';
const THREAD = 'thread-1';
const RUN = 'run-1';
const AT = '2026-01-01T00:00:00.000Z';

let home: string | undefined;

function layoutOf(directory: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(directory, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(directory, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

class ControlOnlyTail extends LocalExecutorRuntimeTail {
  protected readonly runtimes: OrgRuntimeCache = new Map();
  protected readonly capabilities: CapabilityHosts = Object.assign(
    Object.create(CapabilityHosts.prototype) as CapabilityHosts,
    {
      closeAll: async () => {},
      listMcp: async () => [],
    },
  );
  protected readonly terminalSessions: TerminalSessionsPort | undefined = undefined;
  ensured = 0;

  constructor(
    protected readonly persistence: ReturnType<typeof sessionProvider>,
    protected readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  protected detachedRunObservers() {
    return {};
  }

  protected ensure(): Promise<never> {
    this.ensured += 1;
    return new Promise<never>(() => {});
  }

  sessionFor(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  send(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  compact(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  override cancel(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }

  override retry(): Promise<never> {
    return Promise.reject(new Error('not used'));
  }
}

afterEach(() => {
  unbindOrgTransactions();
  if (home !== undefined) {
    invalidateOrgSqliteCache(layoutOf(home), ORG);
    rmSync(home, { recursive: true, force: true });
    home = undefined;
  }
});

describe('LocalExecutor control plane without a capability runtime', () => {
  test('agent change approval settles and enqueues durably without opening the runtime', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-control-'));
    const layout = layoutOf(home);
    const handle = openOrgSqlite(layout, ORG);
    handle.db
      .insert(threadsTable)
      .values({
        id: THREAD,
        orgId: ORG,
        title: THREAD,
        createdAt: AT,
        updatedAt: AT,
      })
      .run();
    handle.db
      .insert(agentsTable)
      .values({
        id: 'agent-requester',
        orgId: ORG,
        name: 'Genie',
        role: 'worker',
        instructions: '',
        config: '{}',
        level: 'top',
        placement: '{"prefer":"any"}',
        status: 'active',
        createdAt: AT,
        updatedAt: AT,
      })
      .run();
    handle.db
      .insert(runsTable)
      .values({
        runId: RUN,
        orgId: ORG,
        threadId: THREAD,
        agentName: 'Genie',
        status: 'needs_input',
        interruptId: 'int-1',
        attempt: 1,
        leaseEpoch: 1,
        lastSeq: 0,
        startThreadSeq: 0,
        via: 'direct',
        createdAt: AT,
        updatedAt: AT,
      })
      .run();
    const session = sessionOfOrg(handle, ORG);
    const provider = sessionProvider(new Map([[ORG, session]]));
    const transactions = transactionStoreOf(session);
    bindOrgTransactions(transactions);
    const executor = new ControlOnlyTail(provider, transactions);

    const approval: ApprovalRecord = {
      id: 'approval-1',
      runId: RUN,
      agentId: 'agent-1',
      threadId: THREAD,
      interruptId: 'int-1',
      kind: 'agent_change',
      question: 'Agent requests a change',
      options: [],
      status: 'approved',
      targetActorId: null,
      decidedBy: null,
      decidedByActorId: 'actor-1',
      decidedAt: AT,
      decisionSeq: 1,
      resumeState: 'applied',
      createdAt: AT,
      archivedAt: null,
      context: {
        source: 'agent_change',
        change: {
          changeId: 'change-1',
          diff: { tools: { before: [], after: ['agents_spawn'] } },
          capabilityDelta: {
            added: ['agents_spawn'],
            removed: [],
            directAdded: [],
            permissionsEscalated: [],
            skillsAdded: [],
            budgetExpanded: [],
            sourcesAdded: [],
            sourceLevelsUpgraded: [],
            secretsAdded: [],
            pluginsEnabled: [],
            mcpServersAdded: [],
            modeChanged: false,
          },
          reason: 'need delegation',
          requestedBy: { agentId: 'agent-requester', name: 'Genie' },
          expiresAt: new Date(0).toISOString(),
        },
      },
    };

    const result = await settleAgentChangeApproval({
      orgId: ORG,
      approval,
      executor,
      waitMs: 0,
    });

    expect(result).toBe('settled');
    expect(executor.ensured).toBeGreaterThan(0);
    const record = await (await executor.lifecycle(ORG)).get(RUN);
    expect(record?.status).toBe('completed');
    const queued = await listQueuedThreadMessages(provider, ORG, THREAD);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.origin).toBe('approval');
    expect(queued[0]?.text).toContain('Capability change approved');
  });
});
