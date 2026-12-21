import { randomUUID } from 'node:crypto';
import type { Logger } from '@harnesys/brix';
import type { WorkflowIssueOperations, WorkflowSpec, WorkspaceRef } from '@harnesys/contracts';

export {
  agentState,
  defaultDecisionOutput,
  FakeAgentSteps,
  FakeDecisionSteps,
  FakeScriptExecutor,
  FakeWaitEvents,
  MemoryArtifactStore,
} from './workflow-runtime.step-fakes.ts';

import type { WorkflowExpressionPort } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import type { AgentStepAdmissionRequest } from '../../../domain/fleet/agent-step-admission.port.ts';
import { AgentStepAdmissionPort } from '../../../domain/fleet/agent-step-admission.port.ts';
import {
  OrgAudit,
  type OrgAuditPage,
  type OrgAuditRow,
} from '../../../domain/fleet/org-audit.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import {
  WorkflowDefinitionReaderPort,
  type WorkflowResolvedDefinition,
  type WorkflowResolvedVersion,
  WorkflowVersionWriterPort,
} from '../../../domain/workflow/run/workflow-definition-reader.port.ts';
import {
  type WorkflowRunSettledEvent,
  WorkflowRunSettlementHookPort,
} from '../../../domain/workflow/run/workflow-run-settlement-hook.port.ts';
import {
  DEFAULT_WORKFLOW_RUNTIME_SETTINGS,
  type WorkflowRuntimeSettings,
  WorkflowRuntimeSettingsPort,
} from '../../../domain/workflow/run/workflow-runtime-settings.port.ts';
import {
  type WorkflowRunStartedThreadEventInput,
  WorkflowThreadEventPort,
} from '../../../domain/workflow/run/workflow-thread-event.port.ts';
import { createWorkflowExpressionPort } from '../../../infra/workflows/runtime/workflow-expression.adapter.ts';

export class ManualClock extends WorkflowClockPort {
  private value: number;
  private ids = 0;

  constructor(startMs = Date.parse('2026-01-01T00:00:00.000Z')) {
    super();
    this.value = startMs;
  }

  override nowMs(): number {
    return this.value;
  }

  override newId(): string {
    this.ids += 1;
    return randomUUID();
  }

  advance(ms: number): void {
    this.value += ms;
  }

  set(ms: number): void {
    this.value = ms;
  }
}

export class NullLogger {
  child(): NullLogger {
    return this;
  }
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

export function nullLogger(): Logger {
  return new NullLogger() as unknown as Logger;
}

export class StaticSettings extends WorkflowRuntimeSettingsPort {
  constructor(
    private settings: WorkflowRuntimeSettings = { ...DEFAULT_WORKFLOW_RUNTIME_SETTINGS },
  ) {
    super();
  }

  set(patch: Partial<WorkflowRuntimeSettings>): void {
    this.settings = { ...this.settings, ...patch };
  }

  override async load(): Promise<WorkflowRuntimeSettings> {
    return this.settings;
  }
}

export class RecordingWorkflowThreadEventPort extends WorkflowThreadEventPort {
  calls: WorkflowRunStartedThreadEventInput[] = [];

  override async recordRunStarted(input: WorkflowRunStartedThreadEventInput): Promise<void> {
    this.calls.push(input);
  }
}

export class FakeDefinitions extends WorkflowDefinitionReaderPort {
  private readonly versions = new Map<string, Map<string, WorkflowResolvedVersion>>();
  private readonly definitions = new Map<string, WorkflowResolvedDefinition>();

  registerWorkflow(input: {
    orgId: string;
    workflowId: string;
    spec: WorkflowSpec;
    name?: string;
    versionId?: string;
    versionNumber?: number;
    active?: boolean;
  }): WorkflowResolvedVersion {
    const versionId = input.versionId ?? randomUUID();
    const resolved: WorkflowResolvedVersion = {
      workflowId: input.workflowId,
      versionId,
      versionNumber: input.versionNumber ?? 1,
      workflowName: input.name ?? `Workflow ${input.workflowId}`,
      spec: input.spec,
    };
    const map = this.versions.get(input.workflowId) ?? new Map<string, WorkflowResolvedVersion>();
    map.set(versionId, resolved);
    this.versions.set(input.workflowId, map);
    const existing = this.definitions.get(input.workflowId);
    const activeVersionId =
      input.active === false ? (existing?.activeVersionId ?? null) : versionId;
    this.definitions.set(input.workflowId, {
      id: input.workflowId,
      name: resolved.workflowName ?? `Workflow ${input.workflowId}`,
      activeVersionId,
      status: 'active',
    });
    return resolved;
  }

  override async resolvePublishedVersion(
    orgId: string,
    workflowId: string,
    versionId?: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    const definition = this.definitions.get(workflowId);
    if (definition === undefined) {
      return undefined;
    }
    const resolvedId = versionId ?? definition.activeVersionId;
    if (resolvedId === null) {
      return undefined;
    }
    return this.versions.get(workflowId)?.get(resolvedId);
  }

  override async resolveVersion(
    _orgId: string,
    workflowId: string,
    versionId: string,
  ): Promise<WorkflowResolvedVersion | undefined> {
    return this.versions.get(workflowId)?.get(versionId);
  }

  override async findDefinition(
    _orgId: string,
    workflowId: string,
  ): Promise<WorkflowResolvedDefinition | undefined> {
    return this.definitions.get(workflowId);
  }
}

export class FakeVersionWriter extends WorkflowVersionWriterPort {
  calls: Array<Parameters<WorkflowVersionWriterPort['saveDraftVersion']>[0]> = [];

  override async saveDraftVersion(
    input: Parameters<WorkflowVersionWriterPort['saveDraftVersion']>[0],
  ): Promise<{ versionId: string; versionNumber?: number }> {
    this.calls.push(input);
    return { versionId: '00000000-0000-4000-8000-000000000099', versionNumber: 2 };
  }
}

export class FakeAgents extends AgentRegistryPort {
  private readonly records = new Map<string, AgentRecord>();

  add(orgId: string, id: string, name = `Agent ${id}`): AgentRecord {
    const now = new Date().toISOString();
    const record: AgentRecord = {
      id,
      orgId,
      name,
      role: 'worker',
      instructions: '',
      budgetUsdDaily: null,
      level: 'delegate',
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
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(`${orgId}:${id}`, record);
    return record;
  }

  override async list(orgId: string): Promise<AgentRecord[]> {
    return [...this.records.values()].filter((record) => record.orgId === orgId);
  }

  override async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.records.get(`${orgId}:${id}`);
  }

  override async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return [...this.records.values()].find(
      (record) => record.orgId === orgId && record.name === name,
    );
  }

  override async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.records.set(`${rec.orgId}:${rec.id}`, rec);
    return rec;
  }

  override async update(
    orgId: string,
    id: string,
    patch: Partial<AgentRecord>,
  ): Promise<AgentRecord> {
    const current = this.records.get(`${orgId}:${id}`);
    if (current === undefined) {
      throw new Error(`agent not found: ${id}`);
    }
    const next = { ...current, ...patch } as AgentRecord;
    this.records.set(`${orgId}:${id}`, next);
    return next;
  }

  override async delete(orgId: string, id: string): Promise<void> {
    this.records.delete(`${orgId}:${id}`);
  }
}

export class FakeAdmission extends AgentStepAdmissionPort {
  requests: AgentStepAdmissionRequest[] = [];
  decision: Awaited<ReturnType<AgentStepAdmissionPort['admit']>> = { kind: 'allowed' };

  override async admit(input: AgentStepAdmissionRequest) {
    this.requests.push(input);
    return this.decision;
  }
}

export class FakeSecrets extends SecretStorePort {
  private readonly values = new Map<string, string>();

  override async get(orgId: string, key: string): Promise<string | null> {
    return this.values.get(`${orgId}:${key}`) ?? null;
  }

  override async set(orgId: string, key: string, value: string): Promise<void> {
    this.values.set(`${orgId}:${key}`, value);
  }

  override async delete(orgId: string, key: string): Promise<void> {
    this.values.delete(`${orgId}:${key}`);
  }

  override async listKeys(orgId: string): Promise<string[]> {
    const prefix = `${orgId}:`;
    return [...this.values.keys()]
      .filter((entry) => entry.startsWith(prefix))
      .map((entry) => entry.slice(prefix.length));
  }
}

export class FakeAudit extends OrgAudit {
  rows: OrgAuditRow[] = [];
  override async append(orgId: string, row: OrgAuditRow): Promise<void> {
    this.rows.push(row);
  }
  override async list(): Promise<OrgAuditPage> {
    return { items: this.rows, total: this.rows.length };
  }
}

export class RecordingSettlementHook extends WorkflowRunSettlementHookPort {
  events: WorkflowRunSettledEvent[] = [];
  override async onRunSettled(event: WorkflowRunSettledEvent): Promise<void> {
    this.events.push(event);
  }
}

export function fakeIssueOperations(): WorkflowIssueOperations & {
  calls: Array<{ operation: string; input: unknown }>;
} {
  const calls: Array<{ operation: string; input: unknown }> = [];
  const record = (operation: string) => async (_context: unknown, input: unknown) => {
    calls.push({ operation, input });
    return { operation, input } as never;
  };
  return {
    calls,
    create: record('create'),
    createMany: record('createMany'),
    get: record('get'),
    update: record('update'),
    move: record('move'),
    comment: record('comment'),
    attach: record('attach'),
    assign: record('assign'),
    wait: record('wait'),
    notify: record('notify'),
  };
}

export function expressionsForTests(): WorkflowExpressionPort {
  return createWorkflowExpressionPort();
}

export function workspaceForTests(path: string): WorkspaceRef {
  return { kind: 'folder', path };
}
