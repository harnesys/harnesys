import { randomUUID } from 'node:crypto';
import type { ApprovalStatus } from '@harnesys/contracts';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import type { ApprovalRecord, ApprovalResumePlan } from '../../domain/approval/approval.ts';
import {
  type ApprovalEvent,
  ApprovalEventsPort,
} from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { FileRuleInsert, FileRuleRecord } from '../../domain/file-access/file-access-rule.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { HostConfig } from '../../domain/machine/machine-config.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type {
  PermissionRuleFilter,
  PermissionRuleRecord,
  PermissionRuleWriteInput,
  ShellRulePatterns,
} from '../../domain/permissions/permission-rule-store.port.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';
import {
  type ResolvedSourceLocation,
  type ResolveSourceLocationInput,
  SourceLocationPort,
} from '../../domain/source/source-location.port.ts';

export class StubFileRules extends FileAccessRulePort {
  readonly inserted: FileRuleInsert[] = [];
  async list(): Promise<FileRuleRecord[]> {
    return [];
  }
  async listForAgent(): Promise<FileRuleRecord[]> {
    return [];
  }
  async insert(rule: FileRuleInsert): Promise<FileRuleRecord> {
    this.inserted.push(rule);
    return {
      id: `rule-${this.inserted.length}`,
      ...rule,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    };
  }
  async remove(): Promise<void> {}
}

export class StubMachineConfig extends MachineConfigPort {
  get(): HostConfig {
    return { id: 'host-1', name: 'Host', listen: '', token: '' };
  }
  set(): void {}
}

export class StubSourceLocation extends SourceLocationPort {
  async resolve(_input: ResolveSourceLocationInput): Promise<ResolvedSourceLocation> {
    throw new Error('not used');
  }
}

export class MemoryApprovalEvents extends ApprovalEventsPort {
  readonly emitted: ApprovalEvent[] = [];
  subscribe(): () => void {
    return () => {};
  }
  emit(_orgId: string, event: ApprovalEvent): void {
    this.emitted.push(event);
  }
}

export { silentLogger } from './approval-logger.fakes.ts';

export class MemoryApprovalStore extends ApprovalStorePort {
  private readonly rows = new Map<string, ApprovalRecord>();

  seed(row: ApprovalRecord): this {
    this.rows.set(row.id, { ...row });
    return this;
  }

  async request(): Promise<{ id: string; created: boolean }> {
    throw new Error('not used');
  }

  async decide(
    _orgId: string,
    input: {
      approvalId: string;
      decision: string;
      surface?: string;
      decidedByActorId?: string | null;
      note?: string;
      resume?: ApprovalResumePlan;
    },
  ): Promise<{ winner: boolean; status: ApprovalStatus }> {
    const row = this.rows.get(input.approvalId);
    if (!row) {
      throw new ApprovalNotFoundException(input.approvalId);
    }
    if (row.status !== 'pending') {
      return { winner: false, status: row.status };
    }
    const status: ApprovalStatus =
      input.decision === 'deny' || input.decision === 'block_path' ? 'denied' : 'approved';
    row.status = status;
    row.resumeState = 'decided';
    row.decidedBy = input.surface ?? null;
    row.decidedByActorId = input.decidedByActorId ?? null;
    row.decidedAt = new Date().toISOString();
    row.context = {
      ...row.context,
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.resume === undefined ? {} : { resume: input.resume }),
    };
    return { winner: true, status };
  }

  async list(): Promise<ApprovalRecord[]> {
    return [];
  }

  async get(_orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    return this.rows.get(approvalId) ?? null;
  }

  async getByRunInterrupt(
    _orgId: string,
    runId: string,
    interruptId: string,
  ): Promise<ApprovalRecord | null> {
    for (const row of this.rows.values()) {
      if (row.runId === runId && row.interruptId === interruptId && row.status === 'pending') {
        return row;
      }
    }
    return null;
  }

  override async findLatestByRunInterrupt(
    _orgId: string,
    runId: string,
    interruptId: string,
  ): Promise<ApprovalRecord | null> {
    return (
      [...this.rows.values()]
        .filter((row) => row.runId === runId && row.interruptId === interruptId)
        .at(-1) ?? null
    );
  }

  async markRunCancelled(_orgId: string, runId: string): Promise<ApprovalRecord[]> {
    const closed: ApprovalRecord[] = [];
    for (const row of this.rows.values()) {
      if (row.runId !== runId || row.status !== 'pending') {
        continue;
      }
      row.status = 'cancelled';
      row.decidedBy = 'system';
      row.decidedByActorId = null;
      row.decidedAt = new Date().toISOString();
      row.decisionSeq += 1;
      closed.push({ ...row });
    }
    return closed;
  }
  async listResumable(
    _orgId: string,
    olderThan: string,
    limit: number,
    after?: { decidedAt: string },
  ): Promise<ApprovalRecord[]> {
    return [...this.rows.values()]
      .filter((row) => row.resumeState === 'decided' && (row.decidedAt ?? '') <= olderThan)
      .sort((left, right) => (left.decidedAt ?? '').localeCompare(right.decidedAt ?? ''))
      .filter((row) => after === undefined || (row.decidedAt ?? '') > after.decidedAt)
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async markResumeApplied(_orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    const row = this.rows.get(approvalId);
    if (row?.resumeState !== 'decided') {
      return null;
    }
    row.resumeState = 'applied';
    return { ...row };
  }

  async markResumeCancelled(_orgId: string, approvalId: string): Promise<ApprovalRecord | null> {
    const row = this.rows.get(approvalId);
    if (row?.resumeState !== 'decided') {
      return null;
    }
    row.status = 'cancelled';
    row.resumeState = 'applied';
    row.decidedBy = 'system';
    row.decidedByActorId = null;
    row.decidedAt = new Date().toISOString();
    row.decisionSeq += 1;
    return { ...row };
  }
  async setArchived(
    _orgId: string,
    approvalId: string,
    archived: boolean,
  ): Promise<ApprovalRecord | null> {
    const row = this.rows.get(approvalId);
    if (row === undefined) {
      return null;
    }
    row.archivedAt = archived ? (row.archivedAt ?? new Date().toISOString()) : null;
    return { ...row };
  }
}

export class StubEventClaims extends EventClaimPort {
  async grant(): Promise<never> {
    throw new Error('not used');
  }
  async findByRun(): Promise<null> {
    return null;
  }
  async findActiveByNode(): Promise<[]> {
    return [];
  }
  async countActiveByNode(): Promise<0> {
    return 0;
  }
  async renew(): Promise<false> {
    return false;
  }
  async markDone(): Promise<false> {
    return false;
  }
  async findExpired(): Promise<[]> {
    return [];
  }
  async releaseExpired(): Promise<0> {
    return 0;
  }
}

export class StubNodeCommands extends NodeCommandQueuePort {
  async enqueue(): Promise<void> {}

  async list(): Promise<[]> {
    return [];
  }

  async claim(): Promise<null> {
    return null;
  }

  async complete(): Promise<void> {}

  async release(): Promise<void> {}

  async remove(): Promise<void> {}

  async removeByRunPlace(): Promise<void> {}

  drain(): Promise<void> {
    return Promise.resolve();
  }
}

export class MemoryPermissionRules extends PermissionRuleStorePort {
  readonly rows: PermissionRuleRecord[] = [];

  async record(orgId: string, input: PermissionRuleWriteInput): Promise<PermissionRuleRecord> {
    const existing = this.rows.find(
      (row) =>
        row.kind === input.kind &&
        row.pattern === input.pattern &&
        row.effect === input.effect &&
        row.agentId === (input.agentId ?? null) &&
        row.hostId === (input.hostId ?? null) &&
        row.action === (input.action ?? null),
    );
    if (existing) {
      return existing;
    }
    const rec: PermissionRuleRecord = {
      id: randomUUID(),
      orgId,
      agentId: input.agentId ?? null,
      hostId: input.hostId ?? null,
      kind: input.kind,
      pattern: input.pattern,
      action: input.action ?? null,
      effect: input.effect,
      decidedBy: input.decidedBy ?? null,
      createdAt: new Date(0).toISOString(),
    };
    this.rows.push(rec);
    return rec;
  }

  async list(orgId: string, filter?: PermissionRuleFilter): Promise<PermissionRuleRecord[]> {
    return this.rows.filter(
      (row) =>
        row.orgId === orgId &&
        (filter?.kind === undefined || row.kind === filter.kind) &&
        (filter?.agentId === undefined ||
          (filter.agentId === null ? row.agentId === null : row.agentId === filter.agentId)),
    );
  }

  async revoke(orgId: string, ruleId: string): Promise<boolean> {
    const index = this.rows.findIndex((row) => row.orgId === orgId && row.id === ruleId);
    if (index < 0) {
      return false;
    }
    this.rows.splice(index, 1);
    return true;
  }

  async hasOperation(orgId: string, agentId: string, operation: string): Promise<boolean> {
    return this.rows.some(
      (row) =>
        row.orgId === orgId &&
        row.kind === 'op' &&
        row.pattern === operation &&
        row.effect === 'allow' &&
        row.agentId === agentId,
    );
  }

  async shellPatterns(orgId: string, agentId: string): Promise<ShellRulePatterns> {
    const patterns: ShellRulePatterns = { allow: [], deny: [] };
    for (const row of this.rows) {
      if (
        row.orgId !== orgId ||
        row.kind !== 'shell-cmd' ||
        (row.agentId !== null && row.agentId !== agentId)
      ) {
        continue;
      }
      if (row.effect === 'allow') {
        patterns.allow.push(row.pattern);
      } else {
        patterns.deny.push(row.pattern);
      }
    }
    return patterns;
  }
}
