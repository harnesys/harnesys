import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { CapabilityScope, ToolDefinition } from 'harnesys';
import { automationsCapability } from 'harnesys';
import type { Kysely } from 'kysely';
import { NoopCalls, testManifest } from '../../../application/addons/addons.fakes.host.ts';
import {
  FakeAudit,
  FakeChannelCatalog,
  FakeTriggerWorkspace,
  InMemoryCatalog,
  InMemoryOrgAddons,
  NullLogger,
} from '../../../application/addons/addons.fakes.ts';
import {
  buildTriggerScripts,
  FakeScriptProcess,
  FakeScriptRuns,
} from '../../../application/addons/trigger-script.fakes.ts';
import { ListTriggerScriptRunsUseCase } from '../../../application/addons/triggers/list-trigger-script-runs.use-case.ts';
import {
  FakeAutomationEvents,
  FakeEventCatalog,
} from '../../../application/addons/triggers/manage-instance.fakes.ts';
import { ManageTriggerInstanceUseCase } from '../../../application/addons/triggers/manage-instance.use-case.ts';
import { TestTriggerScriptUseCase } from '../../../application/addons/triggers/test-trigger-script.use-case.ts';
import { notificationTargetHarness } from '../../../application/notifications/notification-target.fixture.ts';
import { FakeThreads } from '../../../application/threads/thread.fakes.ts';
import {
  addAgentMember,
  MemoryActorStore,
  MemoryThreadMembers,
} from '../../../application/threads/thread-member.fakes.ts';
import { BindingRepositoryPort } from '../../../domain/addons/ports/binding-repository.port.ts';
import type { OrgAddonRow } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import { toThreadRecord } from '../../../domain/thread/thread.ts';
import { AddonTriggerInstanceRepositoryAdapter } from '../../org-sqlite/addon-trigger-instance-repository.adapter.ts';
import { ensureAddonsPlatformSchema } from '../../org-sqlite/org-sql-addons-platform.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import type { OrgSession } from '../../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import type { OrgDB } from '../../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { AutomationAdminAdapter } from './automation-admin.adapter.ts';

const ORG = 'org-1';
const THREAD_ID = '11111111-1111-4111-8111-111111111111';
const AGENT_ID = '22222222-2222-4222-8222-222222222222';
const WEBHOOK_ADDON = 'harnesys.webhook';
const WEBHOOK_KIND = 'webhook.http';
const CRON_ADDON = 'harnesys.scheduler';
const CRON_KIND = 'scheduler.cron';
let open: { db: Kysely<OrgDB>; sqlite: Database } | null = null;
afterEach(async () => {
  unbindOrgTransactions();
  if (open !== null) {
    await open.db.destroy();
    open.sqlite.close();
    open = null;
  }
});
function openDb(): { db: Kysely<OrgDB>; sqlite: Database } {
  const sqlite = new Database(':memory:');
  ensureAddonsPlatformSchema((sql) => sqlite.exec(sql));
  open = { db: createBunSqliteKysely<OrgDB>(sqlite), sqlite };
  return open;
}
class MemoryProvider extends PersistenceProvider {
  readonly dialect = 'sqlite';
  constructor(private readonly db: Kysely<OrgDB>) {
    super();
  }

  async openOrg(orgId: string): Promise<OrgSession> {
    return { orgId, dialect: 'sqlite', kysely: this.db, kyselyReader: this.db };
  }
}

class NoopOrgMachineStore extends OrgMachineStore {
  list() {
    return [];
  }
  upsert(): void {}
  remove(): void {}
  getActive(): string | null {
    return null;
  }
  setActive(): void {}
  get(): undefined {
    return undefined;
  }
}

class NoopBindings extends BindingRepositoryPort {
  async list() {
    return [];
  }
  async accountsFor() {
    return [];
  }
  async byAccount() {
    return [];
  }
  async add(): Promise<void> {}
  async remove(): Promise<void> {}
  async setBindings(): Promise<void> {}
  async removeAddon(): Promise<void> {}
}

function addonRow(addonId: string, version: string): OrgAddonRow {
  return {
    orgId: ORG,
    addonId,
    version,
    enabled: true,
    grantsJson: '[]',
    grantsDigest: '',
    configJson: '{}',
    health: 'stopped',
    lastError: null,
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}

function buildHarness() {
  const { db } = openDb();
  const provider = new MemoryProvider(db);
  unbindOrgTransactions();
  bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  const repo = new AddonTriggerInstanceRepositoryAdapter(
    provider,
    new NoopOrgMachineStore(),
  );
  const orgAddons = new InMemoryOrgAddons();
  const catalog = new InMemoryCatalog();
  const calls = new NoopCalls();
  const threads = new FakeThreads();
  const threadMembers = new MemoryThreadMembers();
  const actors = new MemoryActorStore();

  void orgAddons.upsert(addonRow(WEBHOOK_ADDON, '2.2.2'));
  void orgAddons.upsert(addonRow(CRON_ADDON, '1.6.0'));

  const webhook = testManifest({
    id: WEBHOOK_ADDON,
    version: '2.2.2',
    title: { default: 'Webhook' },
    contributions: [
      {
        id: 'http',
        family: 'trigger',
        descriptor: {
          kind: WEBHOOK_KIND,
          title: { default: 'Webhook' },
          description: { default: '' },
          configFields: [],
          actions: [
            { id: 'status', title: { default: 'Status' }, description: { default: '' } },
            { id: 'test', title: { default: 'Test' }, description: { default: '' } },
          ],
        },
      },
    ],
  });
  const cron = testManifest({
    id: CRON_ADDON,
    version: '1.6.0',
    title: { default: 'Scheduler' },
    contributions: [
      {
        id: 'cron',
        family: 'trigger',
        descriptor: {
          kind: CRON_KIND,
          title: { default: 'Cron' },
          description: { default: '' },
          configFields: [],
          actions: [
            {
              id: 'check_cron',
              title: { default: 'Check cron' },
              description: { default: '' },
            },
          ],
        },
      },
    ],
  });
  catalog.packages.set(`${WEBHOOK_ADDON}@2.2.2`, webhook.pkg);
  catalog.packages.set(`${CRON_ADDON}@1.6.0`, cron.pkg);

  threads.items.set(
    THREAD_ID,
    toThreadRecord({
      id: THREAD_ID,
      orgId: ORG,
      title: 'Automation target',
      kind: 'chat',
      parentThreadId: null,
      forkAt: null,
      inheritedEventCount: 0,
      metadata: {},
      runProfileId: null,
      runDirectory: null,
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    }),
  );
  addAgentMember(threadMembers, actors, ORG, THREAD_ID, AGENT_ID);

  const scriptRuns = new FakeScriptRuns();
  const manage = new ManageTriggerInstanceUseCase(
    orgAddons,
    catalog,
    new FakeEventCatalog(),
    repo,
    calls,
    new FakeAudit(),
    threads,
    threadMembers,
    actors,
    new FakeAutomationEvents(),
    new FakeTriggerWorkspace(),
    scriptRuns,
    new FakeChannelCatalog(),
    notificationTargetHarness().resolver,
    new NullLogger(),
  );
  const automations = new AutomationAdminAdapter(
    orgAddons,
    catalog,
    new NoopBindings(),
    repo,
    manage,
    new ListTriggerScriptRunsUseCase(repo, scriptRuns),
    new TestTriggerScriptUseCase(
      repo,
      buildTriggerScripts(repo).useCase,
      new FakeScriptProcess(),
      new NullLogger(),
    ),
    calls,
    new FakeEventCatalog(),
  );
  const scope: CapabilityScope = {
    orgId: ORG,
    agentId: AGENT_ID,
    sourceIds: [],
    threadId: THREAD_ID,
  };
  const created = automationsCapability.create({ ports: { automations }, spec: {}, scope });
  const tools = new Map<string, ToolDefinition>(
    (created.tools ?? []).map((entry) => [entry.name, entry]),
  );
  return { repo, calls, tools };
}

async function runTool(
  tools: Map<string, ToolDefinition>,
  name: string,
  input: Record<string, unknown>,
) {
  const definition = tools.get(name);
  if (definition === undefined) {
    throw new Error(`missing tool ${name}`);
  }
  return await definition.execute(input, {
    cwd: '/',
    paths: { allow: [] },
  } as never);
}

function bareId(canonical: string): string {
  return canonical.slice(canonical.indexOf('/') + 1);
}

describe('automation trigger instance ids', () => {
  test('webhook and cron instances are addressable by the list id and by the bare id', async () => {
    const { repo, calls, tools } = buildHarness();

    const webhook = (await runTool(tools, 'automation_create', {
      addonId: WEBHOOK_ADDON,
      kind: WEBHOOK_KIND,
      label: 'Hook',
      config: {},
    })) as { instance: { instanceId: string } };
    const webhookId = webhook.instance.instanceId;
    expect(webhookId).toBe(`${ORG}/${bareId(webhookId)}`);

    const list = (await runTool(tools, 'automation_list', {})) as {
      items: Array<{ instanceId: string; addonId: string }>;
    };
    const listed = list.items.find((item) => item.instanceId === webhookId);
    expect(listed?.addonId).toBe(WEBHOOK_ADDON);

    const got = (await runTool(tools, 'automation_get', {
      instanceId: webhookId,
    })) as { instance: { instanceId: string } };
    expect(got.instance.instanceId).toBe(webhookId);
    const gotBare = (await runTool(tools, 'automation_get', {
      instanceId: bareId(webhookId),
    })) as { instance: { instanceId: string } };
    expect(gotBare.instance.instanceId).toBe(webhookId);

    calls.calls.length = 0;
    await runTool(tools, 'automation_action', {
      instanceId: webhookId,
      action: 'status',
    });
    await runTool(tools, 'automation_action', {
      instanceId: bareId(webhookId),
      action: 'test',
      input: { body: '{"text":"probe"}' },
    });
    expect(calls.calls).toEqual([
      `trigger.action:${webhookId}:status`,
      `trigger.action:${webhookId}:test`,
    ]);

    await runTool(tools, 'automation_set_enabled', {
      instanceId: webhookId,
      enabled: false,
    });
    expect((await repo.find(ORG, webhookId))?.enabled).toBe(false);
    await runTool(tools, 'automation_set_enabled', {
      instanceId: bareId(webhookId),
      enabled: true,
    });
    expect((await repo.find(ORG, webhookId))?.enabled).toBe(true);
    const cron = (await runTool(tools, 'automation_create', {
      addonId: CRON_ADDON,
      kind: CRON_KIND,
      label: 'Cron',
      config: { cron: '*/5 * * * *' },
    })) as { instance: { instanceId: string } };
    const cronId = cron.instance.instanceId;
    const cronGot = (await runTool(tools, 'automation_get', {
      instanceId: cronId,
    })) as { instance: { instanceId: string } };
    expect(cronGot.instance.instanceId).toBe(cronId);
    const cronAction = (await runTool(tools, 'automation_action', {
      instanceId: bareId(cronId),
      action: 'check_cron',
      input: { cron: '*/5 * * * *' },
    })) as { action: string };
    expect(cronAction.action).toBe('check_cron');
    await runTool(tools, 'automation_set_enabled', {
      instanceId: bareId(cronId),
      enabled: false,
    });
    expect((await repo.find(ORG, cronId))?.enabled).toBe(false);
  });
});
