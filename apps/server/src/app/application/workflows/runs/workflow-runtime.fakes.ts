import { randomUUID } from 'node:crypto';
import { Logger } from '@harnesys/brix';
import type {
  ActorRef,
  WorkflowIssueOperations,
  WorkflowSpec,
  WorkspaceRef,
} from '@harnesys/contracts';

export { FakeAgents } from './workflow-runtime.agent-fakes.ts';
export { expressionsForTests } from './workflow-runtime.expression.ts';
export { FakeHttpExecutor, FakeToolExecutor } from './workflow-runtime.integration-fakes.ts';
export {
  agentState,
  defaultDecisionOutput,
  defaultLlmOutput,
  FakeAgentSteps,
  FakeDecisionSteps,
  FakeLlmSteps,
  FakeScriptExecutor,
  FakeWaitEvents,
  MemoryArtifactStore,
} from './workflow-runtime.step-fakes.ts';

import type {
  AgentStepAdmissionDecision,
  AgentStepAdmissionRequest,
} from '../../../domain/fleet/agent-step-admission.port.ts';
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
  type WorkflowRunSettledThreadEventInput,
  type WorkflowRunStartedThreadEventInput,
  WorkflowThreadEventPort,
} from '../../../domain/workflow/run/workflow-thread-event.port.ts';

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

export class NullLogger extends Logger {
  override child(): NullLogger {
    return this;
  }
  override debug(): void {}
  override info(): void {}
  override warn(): void {}
  override error(): void {}
}

export function nullLogger(): Logger {
  return new NullLogger();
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
  settledCalls: WorkflowRunSettledThreadEventInput[] = [];

  override async recordRunStarted(input: WorkflowRunStartedThreadEventInput): Promise<void> {
    this.calls.push(input);
  }

  override async recordRunSettled(input: WorkflowRunSettledThreadEventInput): Promise<void> {
    this.settledCalls.push(input);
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
    _orgId: string,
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

export interface SaveDraftVersionInput {
  orgId: string;
  workflowId: string;
  spec: WorkflowSpec;
  sourceRunId: string;
  amendmentId: string;
  actor: ActorRef | null;
  changeNote?: string;
}

export class FakeVersionWriter extends WorkflowVersionWriterPort {
  calls: SaveDraftVersionInput[] = [];

  override async saveDraftVersion(
    input: SaveDraftVersionInput,
  ): Promise<{ versionId: string; versionNumber?: number }> {
    this.calls.push(input);
    return { versionId: '00000000-0000-4000-8000-000000000099', versionNumber: 2 };
  }
}

export class FakeAdmission extends AgentStepAdmissionPort {
  requests: AgentStepAdmissionRequest[] = [];
  decision: AgentStepAdmissionDecision = { kind: 'allowed' };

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
  override async append(_orgId: string, row: OrgAuditRow): Promise<void> {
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
    pollWait: async (context: unknown, input: unknown, deadlineMs: number | null) => {
      calls.push({ operation: 'pollWait', input: { context, input, deadlineMs } });
      return {
        status: 'ready' as const,
        output: { settled: true, reason: 'all-settled' as const, issues: [] },
      };
    },
    notify: record('notify'),
  };
}

export function workspaceForTests(path: string): WorkspaceRef {
  return { kind: 'folder', path };
}
