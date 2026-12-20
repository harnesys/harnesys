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
  fakeCreateThread,
} from '../../../application/addons/triggers/manage-instance.fakes.ts';
import { ManageTriggerInstanceUseCase } from '../../../application/addons/triggers/manage-instance.use-case.ts';
import { TestTriggerScriptUseCase } from '../../../application/addons/triggers/test-trigger-script.use-case.ts';
import { TriggerInstanceLifecycleService } from '../../../application/addons/triggers/trigger-instance-lifecycle.service.ts';
import { TriggerRuntimeSync } from '../../../application/addons/triggers/trigger-runtime-sync.ts';
import { FakeWorkflowTriggerStartPort } from '../../../application/addons/triggers/workflow-target.fakes.ts';
import { notificationTargetHarness } from '../../../application/notifications/notification-target.fixture.ts';
import { FakeThreads } from '../../../application/threads/thread.fakes.ts';
import {
  addAgentMember,
  MemoryActorStore,
  MemoryThreadMembers,
} from '../../../application/threads/thread-member.fakes.ts';
import { OrgMachineStore } from '../../../domain/machine/org-machine-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../../domain/persistence/transaction-context.ts';
import { toThreadRecord } from '../../../domain/thread/thread.ts';
import { AddonTriggerInstanceRepositoryAdapter } from '../../org-sqlite/addon-trigger-instance-repository.adapter.ts';
import { ensureAddonsPlatformSchema } from '../../org-sqlite/org-sql-addons-platform.ts';
import type { OrgSession } from '../../persistence/persistence-provider.ts';
import { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import type { OrgDB } from '../../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../../persistence/sqlite/bun-sqlite-dialect.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { FakeOrgSettings } from '../../runtime/packs/org-manager.port.fakes.ts';
import { addonRow, NoopBindings } from './automation-admin.adapter.fakes.ts';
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

function buildHarness() {
  const { db } = openDb();
  const provider = new MemoryProvider(db);
  unbindOrgTransactions();
  bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  const repo = new AddonTriggerInstanceRepositoryAdapter(provider, new NoopOrgMachineStore());
  const orgAddons = new InMemoryOrgAddons();
  const catalog = new InMemoryCatalog();
  const calls = new NoopCalls();
  const threads = new FakeThreads();
  const threadMembers = new MemoryThreadMembers();
  const actors = new MemoryActorStore();

  void orgAddons.upsert(addonRow(ORG, WEBHOOK_ADDON, '2.2.2'));
  void orgAddons.upsert(addonRow(ORG, CRON_ADDON, '1.6.0'));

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
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    }),
  );
  addAgentMember(threadMembers, actors, ORG, THREAD_ID, AGENT_ID);

  const scriptRuns = new FakeScriptRuns();
  const automationEvents = new FakeAutomationEvents();
  const runtime = new TriggerRuntimeSync(calls, new NullLogger());
  const workflow = new FakeWorkflowTriggerStartPort();
  const manage = new ManageTriggerInstanceUseCase(
    orgAddons,
    catalog,
    new FakeEventCatalog(),
    repo,
    new FakeAudit(),
    threads,
    threadMembers,
    actors,
    automationEvents,
    new FakeTriggerWorkspace(),
    new FakeChannelCatalog(),
    notificationTargetHarness().resolver,
    fakeCreateThread(),
    runtime,
    new TriggerInstanceLifecycleService(
      repo,
      runtime,
      scriptRuns,
      buildTriggerScripts(repo).jobs,
      automationEvents,
    ),
    workflow,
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
    new FakeOrgSettings(),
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
  return { repo, calls, tools, workflow };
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
      targetKind: 'current',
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
      targetKind: 'current',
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

describe('automation workflow targets', () => {
  const WORKFLOW_ID = '66666666-6666-4666-8666-666666666666';
  const WORKFLOW_VERSION = '77777777-7777-4777-8777-777777777777';

  test('workflow target is validated, stored and read back with targetKind workflow', async () => {
    const { repo, tools, workflow } = buildHarness();
    const created = (await runTool(tools, 'automation_create', {
      addonId: CRON_ADDON,
      kind: CRON_KIND,
      label: 'Nightly workflow',
      targetKind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { repo: '{{payload.repo}}' },
      config: { cron: '0 2 * * *' },
    })) as {
      instance: { instanceId: string; targetKind: string; target: Record<string, unknown> };
      delivery: { kind: string; workflowId?: string; workflowVersion?: string };
    };
    expect(workflow.asserts).toEqual([
      { orgId: ORG, workflowId: WORKFLOW_ID, workflowVersion: WORKFLOW_VERSION },
    ]);
    expect(created.instance.targetKind).toBe('workflow');
    expect(created.instance.target).toEqual({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { repo: '{{payload.repo}}' },
    });
    expect(created.delivery).toMatchObject({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
    });
    const stored = await repo.find(ORG, created.instance.instanceId);
    expect(stored).not.toBeNull();
    const got = (await runTool(tools, 'automation_get', {
      instanceId: created.instance.instanceId,
    })) as { instance: { targetKind: string; target: Record<string, unknown> } };
    expect(got.instance.targetKind).toBe('workflow');
    expect(got.instance.target).toMatchObject({ workflowId: WORKFLOW_ID, workflowVersion: WORKFLOW_VERSION });
  });

  test('workflow target retargets through automation_update', async () => {
    const { tools, workflow } = buildHarness();
    const created = (await runTool(tools, 'automation_create', {
      addonId: CRON_ADDON,
      kind: CRON_KIND,
      label: 'Nightly workflow',
      targetKind: 'workflow',
      workflowId: WORKFLOW_ID,
      config: { cron: '0 2 * * *' },
    })) as { instance: { instanceId: string } };
    await runTool(tools, 'automation_update', {
      instanceId: created.instance.instanceId,
      targetKind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { issue: '{{payload.issueId}}' },
    });
    const got = (await runTool(tools, 'automation_get', {
      instanceId: created.instance.instanceId,
    })) as { instance: { targetKind: string; target: Record<string, unknown> } };
    expect(got.instance.targetKind).toBe('workflow');
    expect(got.instance.target).toEqual({
      kind: 'workflow',
      workflowId: WORKFLOW_ID,
      workflowVersion: WORKFLOW_VERSION,
      args: { issue: '{{payload.issueId}}' },
    });
    expect(workflow.asserts).toHaveLength(2);
  });
});
