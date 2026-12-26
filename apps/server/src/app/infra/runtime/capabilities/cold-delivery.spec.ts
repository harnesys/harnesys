import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import type { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import type { TerminalSessionsPort } from '../../../domain/terminal/terminal-session.port.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from '../../org-sqlite/org-sqlite-session.ts';
import { agentsTable, threadsTable } from '../../org-sqlite/schema/index.ts';
import {
  sessionOfOrg,
  sessionProvider,
  transactionStoreOf,
} from '../../persistence/sqlite/persistence-session.fixture.ts';
import { CapabilityHosts } from '../capabilities/capability-hosts.ts';
import { LocalExecutorRuntimeTail } from '../local-executor-runtime-tail.ts';
import type { OrgRuntime } from '../org-runtime.types.ts';
import type { OrgRuntimeCache } from '../org-runtime-cache.ts';

const ORG = 'org-cold';
const THREAD = 'thread-cold';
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

class FakeRuntime {
  readonly drained: string[] = [];
  kicks = 0;

  async drainMessageQueue(threadId: string) {
    this.drained.push(threadId);
    return { status: 'delivered', runId: 'run-delivered' } as const;
  }

  kick(): void {
    this.kicks += 1;
  }
}

class ColdTail extends LocalExecutorRuntimeTail {
  protected readonly runtimes: OrgRuntimeCache = new Map();
  protected readonly capabilities: CapabilityHosts = Object.assign(
    Object.create(CapabilityHosts.prototype) as CapabilityHosts,
    {
      closeAll: async () => {},
      listMcp: async () => [],
    },
  );
  protected readonly terminalSessions: TerminalSessionsPort | undefined = undefined;
  ensureCalls = 0;
  releaseEnsure: () => void = () => {};
  ensureGate: Promise<void>;
  readonly runtime = new FakeRuntime();

  constructor(
    protected readonly persistence: ReturnType<typeof sessionProvider>,
    protected readonly transactions: OrgTransactionPort,
  ) {
    super();
    this.ensureGate = new Promise<void>((resolve) => {
      this.releaseEnsure = resolve;
    });
  }

  protected detachedRunObservers() {
    return {};
  }

  protected async ensure(): Promise<OrgRuntime> {
    this.ensureCalls += 1;
    await this.ensureGate;
    return this.runtime as never;
  }

  scheduleKick(orgId: string): void {
    this.kickRuntimeWhenReady(orgId);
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

function setupTail() {
  home = mkdtempSync(join(tmpdir(), 'harnesys-cold-'));
  const layout = layoutOf(home);
  const handle = openOrgSqlite(layout, ORG);
  handle.db
    .insert(threadsTable)
    .values({ id: THREAD, orgId: ORG, title: THREAD, createdAt: AT, updatedAt: AT })
    .run();
  handle.db
    .insert(agentsTable)
    .values({
      id: 'agent-1',
      orgId: ORG,
      name: 'Agent',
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
  const session = sessionOfOrg(handle, ORG);
  const provider = sessionProvider(new Map([[ORG, session]]));
  const transactions = transactionStoreOf(session);
  bindOrgTransactions(transactions);
  return { provider, transactions, tail: new ColdTail(provider, transactions) };
}

afterEach(() => {
  unbindOrgTransactions();
  if (home !== undefined) {
    invalidateOrgSqliteCache(layoutOf(home), ORG);
    rmSync(home, { recursive: true, force: true });
    home = undefined;
  }
});

describe('cold runtime delivery', () => {
  test('cold enqueue and detached drain schedule async runtime delivery and kick', async () => {
    const { tail } = setupTail();

    const enqueued = await tail.enqueueThreadMessage(ORG, {
      threadId: THREAD,
      text: 'deliver me',
      targetAgentIds: ['agent-1'],
      origin: 'agent',
    });
    expect(enqueued.itemIds).toHaveLength(1);
    expect(tail.ensureCalls).toBe(1);
    expect(tail.runtime.drained).toEqual([]);

    const drained = await tail.drainMessageQueue(ORG, THREAD);
    expect(drained).toEqual({ status: 'busy' });
    expect(tail.ensureCalls).toBeGreaterThanOrEqual(2);

    tail.releaseEnsure();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tail.runtime.drained).toContain(THREAD);
    expect(tail.runtime.kicks).toBeGreaterThan(0);
  });

  test('detached retry kick opens the runtime and kicks the claimer when ready', async () => {
    const { tail } = setupTail();
    tail.releaseEnsure();
    tail.scheduleKick(ORG);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(tail.ensureCalls).toBe(1);
    expect(tail.runtime.kicks).toBeGreaterThan(0);
  });
});
