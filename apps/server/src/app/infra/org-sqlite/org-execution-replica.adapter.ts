import { Injectable, type ModuleInitHook } from '@harnesys/brix';
import type { OrgExecutionSnapshot, SnapshotAckStatus } from '@harnesys/contracts';
import { CONSOLE_LOGGER, type Logger } from 'harnesys';
import {
  OrgExecutionReplicaPort,
  type ReplicaApplyResult,
} from '../../domain/fleet/org-execution-replica.port.ts';
import {
  decideSnapshotApply,
  hasCurrentSnapshotSchema,
  isReplicaReadyForRevision,
} from '../../domain/fleet/org-execution-snapshot.apply.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  absentSourceIds,
  markMaterializationsAbsent,
  markProjectionsAbsent,
  markWorktreesAbsent,
  type ReconcilePorts,
  stopTerminalsUnder,
} from './org-execution-replica.reconcile.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

interface ReplicaRow {
  revision: number;
  status: string;
  payload_json: string;
}

interface ApplyOutcome {
  status: SnapshotAckStatus;
  revision: number;
  applied: boolean;
  snapshot: OrgExecutionSnapshot | null;
  reason?: string;
}

@Injectable()
export class OrgExecutionReplicaAdapter extends OrgExecutionReplicaPort implements ModuleInitHook {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly machineConfig?: MachineConfigPort,
    private readonly materializations?: SourceMaterializationPort,
    private readonly worktrees?: RepositoryWorktreePort,
    private readonly containers?: WorkspaceContainerPort,
    private readonly terminals?: TerminalSessionsPort,
    private readonly store?: OrgMachineStore,
  ) {
    super();
    this.log = CONSOLE_LOGGER;
  }

  private readonly log: Logger;

  onModuleInit(): void {
    void this.clearLegacyReplicas().catch((err: unknown) => {
      this.log.warn('replica boot cleanup failed', {
        err: err instanceof Error ? err.message : String(err),
      });
    });
  }

  async apply(orgId: string, snapshot: OrgExecutionSnapshot): Promise<ReplicaApplyResult> {
    const decision = decideSnapshotApply(snapshot);
    return await orgTransactions()
      .runInTransaction(
        orgId,
        async (): Promise<ApplyOutcome> => {
          await this.provider.openOrg(orgId);
          const executor = writeExecutorFor(orgId);
          const stored = await executor
            .selectFrom('org_execution_replica')
            .select(['revision', 'status', 'payload_json'])
            .where('org_id', '=', orgId)
            .executeTakeFirst();
          const storedCurrent = stored !== undefined && this.currentPayload(stored);
          if (stored && !storedCurrent) {
            await executor
              .deleteFrom('org_execution_replica')
              .where('org_id', '=', orgId)
              .execute();
          } else if (stored && storedCurrent && stored.revision > decision.revision) {
            return {
              status: 'accepted' as const,
              revision: stored.revision,
              applied: false,
              snapshot: null,
            };
          }
          const now = new Date().toISOString();
          const values =
            decision.status === 'accepted' && decision.snapshot
              ? {
                  revision: decision.revision,
                  schema_version: decision.snapshot.schemaVersion,
                  status: decision.status,
                  payload_json: JSON.stringify(decision.snapshot),
                  accepted_at: now,
                }
              : {
                  revision: decision.revision,
                  schema_version:
                    typeof snapshot.schemaVersion === 'number' ? snapshot.schemaVersion : 0,
                  status: decision.status,
                  payload_json: JSON.stringify(snapshot),
                  accepted_at: now,
                };
          await executor
            .insertInto('org_execution_replica')
            .values({ org_id: orgId, ...values })
            .onConflict((conflict) => conflict.columns(['org_id']).doUpdateSet(values))
            .execute();
          return {
            status: decision.status,
            revision: decision.revision,
            applied: decision.status === 'accepted',
            snapshot: decision.snapshot,
            ...(decision.reason ? { reason: decision.reason } : {}),
          };
        },
        'replica apply',
      )
      .then(async (result) => {
        if (result.applied && result.snapshot) {
          await this.reconcile(orgId, result.snapshot).catch((err: unknown) => {
            this.log.warn('replica reconcile failed', {
              orgId,
              err: err instanceof Error ? err.message : String(err),
            });
          });
        }
        return {
          status: result.status,
          revision: result.revision,
          ...(result.reason ? { reason: result.reason } : {}),
        };
      });
  }

  async get(orgId: string): Promise<OrgExecutionSnapshot | null> {
    const row = await this.findRow(orgId);
    if (row?.status !== 'accepted') {
      return null;
    }
    return decideSnapshotApply(this.parsePayload(row)).snapshot;
  }

  async acceptedRevision(orgId: string): Promise<number | null> {
    const row = await this.findRow(orgId);
    if (row?.status !== 'accepted' || !this.currentPayload(row)) {
      return null;
    }
    return row.revision;
  }

  async isCompatible(orgId: string): Promise<boolean> {
    return (await this.acceptedRevision(orgId)) !== null;
  }

  async isReadyForRevision(orgId: string, configRevision: number): Promise<boolean> {
    const row = await this.findRow(orgId);
    if (!row) {
      return false;
    }
    return isReplicaReadyForRevision(
      {
        revision: row.revision,
        status: row.status as 'accepted' | 'incompatible',
        payload: this.parsePayload(row),
      },
      configRevision,
    );
  }

  private async clearLegacyReplicas(): Promise<void> {
    if (!this.store) {
      return;
    }
    for (const entry of this.store.list()) {
      await orgTransactions().runInTransaction(
        entry.orgId,
        async () => {
          await this.provider.openOrg(entry.orgId);
          const executor = writeExecutorFor(entry.orgId);
          const rows = await executor
            .selectFrom('org_execution_replica')
            .select(['revision', 'status', 'payload_json'])
            .where('org_id', '=', entry.orgId)
            .execute();
          if (rows.every((row) => this.currentPayload(row))) {
            return;
          }
          await executor
            .deleteFrom('org_execution_replica')
            .where('org_id', '=', entry.orgId)
            .execute();
        },
        'replica legacy cleanup',
      );
    }
  }

  private currentPayload(row: ReplicaRow): boolean {
    return hasCurrentSnapshotSchema(this.parsePayload(row));
  }

  private parsePayload(row: ReplicaRow): unknown {
    try {
      return JSON.parse(row.payload_json);
    } catch {
      return null;
    }
  }

  private async reconcile(orgId: string, snapshot: OrgExecutionSnapshot): Promise<void> {
    const { machineConfig, materializations, worktrees, containers, terminals } = this;
    if (!machineConfig || !materializations || !worktrees) {
      return;
    }
    const hostId = machineConfig.get().id;
    const present = new Set(snapshot.sources.map((source) => source.id));
    const locals = await materializations.listForHost(orgId, hostId);
    const projections = await materializations.listProjectionsForHost(orgId, hostId);
    const worktreeRows = await worktrees.listForOrgHost(orgId, hostId);
    const absent = absentSourceIds(present, [locals, projections, worktreeRows]);
    if (absent.size === 0) {
      return;
    }
    const ports: ReconcilePorts = { materializations, worktrees, containers, terminals };
    const roots: string[] = [];
    await markMaterializationsAbsent({ ports, orgId, hostId, rows: locals, absent, roots });
    await markProjectionsAbsent({ ports, orgId, hostId, rows: projections, absent, roots });
    await markWorktreesAbsent(ports, orgId, worktreeRows, absent, roots);
    for (const sourceId of absent) {
      await containers?.release(orgId, `source:${sourceId}@${hostId}`).catch(() => undefined);
    }
    stopTerminalsUnder(terminals, orgId, roots);
  }

  private async findRow(orgId: string): Promise<ReplicaRow | undefined> {
    const session = await this.provider.openOrg(orgId);
    return await kyselyExecutorFor(orgId, session)
      .selectFrom('org_execution_replica')
      .select(['revision', 'status', 'payload_json'])
      .where('org_id', '=', orgId)
      .executeTakeFirst();
  }
}
