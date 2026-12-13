import { describe, expect, test } from 'bun:test';
import type { RunAcceptedResponse, SendThreadRunBody } from '@harnesys/contracts';
import { InMemoryRunEventStore } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import type { PlacementResult } from '../../domain/fleet/placement.ts';
import {
  RunAdmissionPort,
  type RunAdmissionRequest,
  type RunAdmissionUsage,
} from '../../domain/fleet/run-admission.port.ts';
import { evaluateRunCapacity, type RunCapacityUsage } from '../../domain/fleet/run-capacity.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import {
  LocalExecutorPort,
  type SendLocalRunInput,
} from '../../domain/thread/local-executor.port.ts';
import { ThreadValidationException } from '../../domain/thread/thread.error.ts';
import { AdmitRunCapacityUseCase } from '../fleet/admit-run-capacity.use-case.ts';
import { dispatchPlacedRun, type RunDispatchInput } from './send-thread-dispatch.ts';
import { memoryThread } from './thread.fakes.ts';

const ORG = 'org-1';
const THREAD = 'thread-1';
const AGENT = 'agent-1';
const RUN = 'run-1';
const LOCAL_NODE = 'node-local';

function unused(): never {
  throw new Error('not used');
}

class SeatAdmission extends RunAdmissionPort {
  readonly leases = new Set<string>();

  async admit(input: RunAdmissionRequest) {
    const decision = evaluateRunCapacity({
      limits: [...input.scopes],
      usage: this.usageOf(),
    });
    if (decision.kind === 'allowed') {
      this.leases.add(input.runId);
    }
    return decision;
  }

  async release(_orgId: string, runId: string): Promise<void> {
    this.leases.delete(runId);
  }

  async usage(): Promise<RunAdmissionUsage> {
    return { organization: 0, boards: new Map(), columns: new Map(), agents: new Map(), queued: 0 };
  }

  async reconcile(): Promise<void> {}

  private usageOf(): RunCapacityUsage {
    return {
      organization: { busy: this.leases.size, queued: 0 },
      board: { busy: 0, queued: 0 },
      column: { busy: 0, queued: 0 },
      agent: { busy: 0, queued: 0 },
    };
  }
}

class StubSettings extends OrgSettingsPort {
  get(): never {
    return unused();
  }
  async load() {
    return { maxConcurrentRuns: 1, timezone: 'UTC' } as never;
  }
  set(): never {
    return unused();
  }
  evict(): void {}
}

class StubOrgs extends OrgMachineStore {
  list() {
    return [];
  }
  upsert(): void {}
  remove(): void {}
  getActive() {
    return null;
  }
  setActive(): void {}
  get(orgId: string) {
    return { orgId, name: 'Acme', description: '', role: 'relay' as const };
  }
}

class StubAttachments extends AttachmentRepositoryPort {
  listByThread(): never {
    return unused();
  }
  findById(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
  insert(): never {
    return unused();
  }
  removeByThread(): never {
    return unused();
  }
}

class StubMachine extends MachineConfigPort {
  get() {
    return { id: LOCAL_NODE, name: 'local', listen: '', token: '' };
  }
  set(): void {}
}

class RecordingExecutor extends LocalExecutorPort {
  readonly sends: SendLocalRunInput[] = [];
  readonly store = new InMemoryRunEventStore();
  failure: Error | null = null;

  async send(input: SendLocalRunInput): Promise<RunAcceptedResponse> {
    if (this.failure !== null) {
      throw this.failure;
    }
    this.sends.push(input);
    return {
      runId: input.runId ?? 'minted-run',
      threadId: input.threadId,
      status: 'queued' as const,
    };
  }

  events(): Promise<InMemoryRunEventStore> {
    return Promise.resolve(this.store);
  }

  lifecycle(): never {
    return unused();
  }
  sessionFor(): never {
    return unused();
  }
  enqueueThreadMessage(): never {
    return unused();
  }
  compact(): never {
    return unused();
  }
  undoThreadCompact(): never {
    return unused();
  }
  drainMessageQueue(): never {
    return unused();
  }
  cancel(): never {
    return unused();
  }
  retry(): never {
    return unused();
  }
  truncateThreadFrom(): never {
    return unused();
  }
  removeThreadEvent(): never {
    return unused();
  }
  stream(): never {
    return unused();
  }
  tickWaitTimers(): never {
    return unused();
  }
  wakeRuns(): never {
    return unused();
  }
  countWaitingTimers(): never {
    return unused();
  }
  listMcpServers(): never {
    return unused();
  }
  invalidateRuntime(): Promise<void> {
    return Promise.resolve();
  }
}

function fixture() {
  const admission = new SeatAdmission();
  const executor = new RecordingExecutor();
  const admit = new AdmitRunCapacityUseCase(
    new StubSettings(),
    new StubOrgs(),
    { findById: async () => undefined } as never,
    { findById: async () => undefined } as never,
    admission,
  );
  const deps = {
    admit,
    admission,
    attachments: new StubAttachments(),
    executor,
    issueRemote: {} as never,
    issueWaiting: {} as never,
    machineConfig: new StubMachine(),
  };
  return { admission, executor, deps };
}

function localDecision(): PlacementResult {
  return {
    kind: 'selected',
    nodeId: LOCAL_NODE,
    request: {
      runId: RUN,
      profileId: 'profile-1',
      profileSource: 'organization',
      requiredSources: [],
    },
    candidates: [],
  };
}

function input(decision: PlacementResult): RunDispatchInput {
  return {
    request: {
      orgId: ORG,
      threadId: THREAD,
      body: { text: 'go' } as SendThreadRunBody,
      attribution: { via: 'agent' },
      trigger: { kind: 'chat', id: THREAD },
    },
    thread: memoryThread({ id: THREAD, orgId: ORG }),
    agent: { id: AGENT, name: 'Builder', config: {} } as AgentRecord,
    decision,
    attachments: [],
    requestedSkills: [],
    runText: 'go',
    environment: { anchor: null, cwd: 'thread', provenance: 'fallback' },
  };
}

describe('dispatchPlacedRun local run identity', () => {
  test('the admitted run id is the run the executor creates and the lease it releases', async () => {
    const parts = fixture();
    const result = await dispatchPlacedRun(parts.deps, input(localDecision()));

    expect(parts.executor.sends[0]?.runId).toBe(RUN);
    expect(parts.admission.leases).toEqual(new Set([RUN]));
    expect(result.accepted).toMatchObject({ runId: RUN });

    await parts.admission.release(ORG, RUN);
    expect(parts.admission.leases.size).toBe(0);
  });

  test('a dispatch failure releases the lease the admission took', async () => {
    const parts = fixture();
    parts.executor.failure = new ThreadValidationException(`thread ${THREAD} is busy`);

    await expect(dispatchPlacedRun(parts.deps, input(localDecision()))).rejects.toBeInstanceOf(
      ThreadValidationException,
    );
    expect(parts.admission.leases.size).toBe(0);
  });
});
