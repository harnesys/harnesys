import type { JsonObject } from '@harnesys/sdk';
import type { AddonBindingRow } from '../../../../domain/addons/ports/binding-repository.port.ts';
import { BindingRepositoryPort } from '../../../../domain/addons/ports/binding-repository.port.ts';
import type {
  EnsureRunReason,
  InstanceSnapshot,
} from '../../../../domain/addons/ports/instance-supervisor.port.ts';
import { InstanceSupervisorPort } from '../../../../domain/addons/ports/instance-supervisor.port.ts';
import type { JobStateRow } from '../../../../domain/addons/ports/job-state-repository.port.ts';
import { JobStateRepositoryPort } from '../../../../domain/addons/ports/job-state-repository.port.ts';
import type { OrgAddonRow } from '../../../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../../../domain/addons/ports/org-addon-repository.port.ts';
import type {
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type {
  WorkerLeaseClaim,
  WorkerLeaseRelease,
  WorkerLeaseState,
} from '../../../../domain/addons/ports/worker-lease.port.ts';
import { AddonWorkerLeasePort } from '../../../../domain/addons/ports/worker-lease.port.ts';
import type {
  HostEventEnvelope,
  HostEventHandler,
  HostEventSubscription,
} from '../../../../domain/events/event-bus.port.ts';
import { EventBusPort } from '../../../../domain/events/event-bus.port.ts';

export class FakeBindingRepository extends BindingRepositoryPort {
  rows: AddonBindingRow[] = [];
  override async list(): Promise<AddonBindingRow[]> {
    return [...this.rows];
  }
  override async accountsFor(
    orgId: string,
    addonId: string,
    connectionId: string,
  ): Promise<AddonBindingRow[]> {
    return this.rows.filter(
      (row) => row.orgId === orgId && row.addonId === addonId && row.connectionId === connectionId,
    );
  }
  override async byAccount(orgId: string, accountId: string): Promise<AddonBindingRow[]> {
    return this.rows.filter((row) => row.orgId === orgId && row.accountId === accountId);
  }
  override async add(row: AddonBindingRow): Promise<void> {
    this.rows.push(row);
  }
  override async remove(): Promise<void> {}
  override async setBindings(): Promise<void> {}
  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.addonId === addonId));
  }
}

export class FakeOrgAddonRepository extends OrgAddonRepositoryPort {
  rows = new Map<string, OrgAddonRow>();
  override async list(): Promise<OrgAddonRow[]> {
    return [...this.rows.values()];
  }
  override async listAll(): Promise<OrgAddonRow[]> {
    return [...this.rows.values()];
  }
  override async find(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    return this.rows.get(`${orgId}/${addonId}`) ?? null;
  }
  override async findForUpdate(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    return this.rows.get(`${orgId}/${addonId}`) ?? null;
  }
  override async upsert(row: OrgAddonRow): Promise<void> {
    this.rows.set(`${row.orgId}/${row.addonId}`, row);
  }
  override async setEnabled(orgId: string, addonId: string, enabled: boolean): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}`);
    if (row !== undefined) {
      row.enabled = enabled;
    }
  }
  override async updateGrants(): Promise<void> {}
  override async updateConfig(orgId: string, addonId: string, configJson: string): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}`);
    if (row !== undefined) {
      row.configJson = configJson;
    }
  }
  override async updateHealth(): Promise<void> {}
  override async remove(orgId: string, addonId: string): Promise<void> {
    this.rows.delete(`${orgId}/${addonId}`);
  }
}

export class FakeTriggerInstanceRepository extends TriggerInstanceRepositoryPort {
  rows = new Map<string, TriggerInstanceRow>();
  fires = new Set<string>();
  override async list(orgId: string, addonId?: string): Promise<TriggerInstanceRow[]> {
    return [...this.rows.values()].filter(
      (row) => row.orgId === orgId && (addonId === undefined || row.addonId === addonId),
    );
  }
  override async find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null> {
    return this.rows.get(`${orgId}/${instanceId}`) ?? null;
  }
  override async create(row: TriggerInstanceRow): Promise<TriggerInstanceRow> {
    this.rows.set(`${row.orgId}/${row.id}`, row);
    return row;
  }
  override async update(
    orgId: string,
    instanceId: string,
    patch: TriggerInstancePatch,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${instanceId}`);
    if (row !== undefined) {
      Object.assign(row, patch);
    }
  }
  override async remove(orgId: string, instanceId: string): Promise<void> {
    this.rows.delete(`${orgId}/${instanceId}`);
  }
  override async removeAddon(): Promise<void> {}
  override async recordFire(
    instanceId: string,
    runKey: string,
    _firedAt: number,
  ): Promise<boolean> {
    const key = `${instanceId}/${runKey}`;
    if (this.fires.has(key)) {
      return false;
    }
    this.fires.add(key);
    return true;
  }
  override async cleanupFires(): Promise<void> {}
}

export class FakeJobStateRepository extends JobStateRepositoryPort {
  rows = new Map<string, JobStateRow>();
  override async list(): Promise<JobStateRow[]> {
    return [...this.rows.values()];
  }
  override async listAll(): Promise<JobStateRow[]> {
    return [...this.rows.values()];
  }
  override async find(orgId: string, addonId: string, jobId: string): Promise<JobStateRow | null> {
    return this.rows.get(`${orgId}/${addonId}/${jobId}`) ?? null;
  }
  override async upsert(row: JobStateRow): Promise<void> {
    this.rows.set(`${row.orgId}/${row.addonId}/${row.jobId}`, row);
  }
  override async recordRun(
    orgId: string,
    addonId: string,
    jobId: string,
    ranAt: number,
    status: string | null,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}/${jobId}`);
    if (row !== undefined) {
      row.lastRunAt = ranAt;
      row.lastStatus = status;
    }
  }
  override async setEnabled(
    orgId: string,
    addonId: string,
    jobId: string,
    enabled: boolean,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}/${jobId}`);
    if (row !== undefined) {
      row.enabled = enabled;
    }
  }
  override async setNextRunAt(
    orgId: string,
    addonId: string,
    jobId: string,
    nextRunAt: number | null,
  ): Promise<void> {
    const row = this.rows.get(`${orgId}/${addonId}/${jobId}`);
    if (row !== undefined) {
      row.nextRunAt = nextRunAt;
    }
  }
  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    for (const key of this.rows.keys()) {
      if (key.startsWith(`${orgId}/${addonId}/`)) {
        this.rows.delete(key);
      }
    }
  }
}

export class FakeInstanceSupervisor extends InstanceSupervisorPort {
  ensureCalls: EnsureRunReason[] = [];
  override async ensureRunning(
    orgId: string,
    addonId: string,
    reason: EnsureRunReason,
  ): Promise<InstanceSnapshot> {
    this.ensureCalls.push(reason);
    return {
      orgId,
      addonId,
      generation: 1,
      state: 'running',
      restarts: 0,
    };
  }
  override async stop(): Promise<void> {}
  override async restart(): Promise<InstanceSnapshot> {
    return { orgId: '', addonId: '', generation: 0, state: 'running', restarts: 0 };
  }
  override snapshot(): InstanceSnapshot | null {
    return null;
  }
  override mirrorHealth(): void {}
}

export class FakeWorkerLeasePort extends AddonWorkerLeasePort {
  private readonly held = new Map<
    string,
    { holderId: string; epoch: number; expiresAtMs: number }
  >();

  override async claim(input: WorkerLeaseClaim): Promise<WorkerLeaseState> {
    const key = `${input.orgId}/${input.addonId}/${input.workerId}`;
    const existing = this.held.get(key);
    if (
      existing !== undefined &&
      existing.holderId !== input.holderId &&
      existing.expiresAtMs > input.nowMs
    ) {
      return {
        held: false,
        epoch: existing.epoch,
        expiresAt: new Date(existing.expiresAtMs).toISOString(),
      };
    }
    const epoch = (existing?.epoch ?? 0) + 1;
    const expiresAtMs = input.nowMs + input.ttlMs;
    this.held.set(key, { holderId: input.holderId, epoch, expiresAtMs });
    return {
      held: true,
      epoch,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  override async release(input: WorkerLeaseRelease): Promise<boolean> {
    const key = `${input.orgId}/${input.addonId}/${input.workerId}`;
    const existing = this.held.get(key);
    if (existing === undefined || existing.holderId !== input.holderId) {
      return false;
    }
    this.held.delete(key);
    return true;
  }
}

export interface PublishedEvent {
  orgId: string;
  name: string;
  payload: unknown;
}

export class FakeEventBus extends EventBusPort {
  readonly published: PublishedEvent[] = [];
  private readonly handlers = new Map<string, Set<HostEventHandler>>();

  override publish(orgId: string, name: string, payload: unknown): void {
    this.published.push({ orgId, name, payload });
    for (const handler of this.matching(orgId, name)) {
      handler(this.envelope(orgId, name, payload));
    }
  }

  override subscribe(
    orgId: string,
    patterns: readonly string[],
    handler: HostEventHandler,
  ): HostEventSubscription {
    for (const pattern of patterns) {
      const key = `${orgId}::${pattern}`;
      const set = this.handlers.get(key) ?? new Set<HostEventHandler>();
      set.add(handler);
      this.handlers.set(key, set);
    }
    return {
      close: () => {
        for (const pattern of patterns) {
          this.handlers.get(`${orgId}::${pattern}`)?.delete(handler);
        }
      },
    };
  }

  emit(orgId: string, name: string, payload: JsonObject): void {
    this.publish(orgId, name, payload);
  }

  private matching(orgId: string, name: string): HostEventHandler[] {
    const found: HostEventHandler[] = [];
    for (const [key, set] of this.handlers.entries()) {
      if (!key.startsWith(`${orgId}::`)) {
        continue;
      }
      const pattern = key.split('::')[1];
      if (pattern === undefined) {
        continue;
      }
      if (patternMatch(pattern, name)) {
        found.push(...set);
      }
    }
    return found;
  }

  private envelope(orgId: string, name: string, payload: unknown): HostEventEnvelope {
    return { name, version: 1, orgId, occurredAt: new Date().toISOString(), payload };
  }
}

function patternMatch(pattern: string, name: string): boolean {
  if (pattern === '*') {
    return true;
  }
  if (pattern.endsWith('.*')) {
    return name.startsWith(pattern.slice(0, -1));
  }
  return pattern === name;
}
