import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable, ValidationException } from '@harnesys/brix';
import type {
  PromoteAcceptResponse,
  PromoteCompleteBody,
  PromoteCompleteResponse,
  PromoteIdentitySliceResponse,
  PromoteStartResponse,
} from '@harnesys/contracts';
import { PromoteIdentitySliceResponseSchema } from '@harnesys/contracts';
import {
  NodeNotFoundException,
  NotRelayOrgException,
  NotWorkerOrgException,
  PromoteInvalidException,
} from '../../domain/fleet/fleet.error.ts';
import { NodeIdentityStore } from '../../domain/fleet/node-identity-store.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { PromoteSessionStore } from '../../domain/fleet/promote-session.port.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import { type UserRecord, UserRepository } from '../../domain/identity/user-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourceBackupSelectionPort } from '../../domain/source/source-backup-selection.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { hashNodeToken } from '../fleet/hash-node-token.ts';
import {
  acceptPostgresPromotion,
  importPromoteDataArchive,
  notifyPromoteComplete,
  type PromoteTransferDeps,
  shouldImportDataArchive,
} from './promote-relay.transfer.ts';

const PROMOTE_TTL_MS = 15 * 60_000;

export { shouldImportDataArchive };

export interface PromoteStartInput {
  orgId: string;
  targetNodeId: string;
  newRelayUrl: string;
}

export interface PromoteAcceptInput {
  orgId: string;
  sourceRelayUrl: string;
  promoteToken: string;
}

export interface IdentitySlice {
  users: UserRecord[];
  memberships: MembershipRecord[];
}

@Injectable()
export class PromoteRelayUseCase {
  constructor(
    private readonly sessions: PromoteSessionStore,
    private readonly nodes: NodeRepository,
    private readonly identities: NodeIdentityStore,
    private readonly store: OrgMachineStore,
    private readonly machineConfig: MachineConfigPort,
    private readonly dataPack: OrgDataPackPort,
    private readonly users: UserRepository,
    private readonly memberships: MembershipRepository,
    private readonly identitySessions: SessionStore,
    private readonly keys: TicketKeyStore,
    private readonly orgDb: OrgDbPort,
    private readonly storage: DeploymentStoragePort,
    private readonly transactions: OrgTransactionPort,
    private readonly sources: SourceRegistryPort,
    private readonly backupSelection: SourceBackupSelectionPort,
  ) {}

  async start(input: PromoteStartInput): Promise<PromoteStartResponse> {
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    const newRelayUrl = input.newRelayUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(newRelayUrl)) {
      throw new ValidationException('newRelayUrl must start with http:// or https://');
    }
    const target = await this.nodes.findById(input.orgId, input.targetNodeId);
    if (target?.role !== 'worker') {
      throw new NodeNotFoundException(input.targetNodeId);
    }
    const host = this.machineConfig.get();
    const sourceToken = randomBytes(32).toString('base64url');
    const sourceNodeId = host.id;
    await this.transactions.runInTransaction(input.orgId, async () => {
      const existing = await this.nodes.findById(input.orgId, sourceNodeId);
      if (!existing) {
        await this.nodes.insert(input.orgId, {
          id: sourceNodeId,
          name: host.name,
          role: 'worker',
          tokenHash: hashNodeToken(sourceToken),
          enrolledAt: new Date().toISOString(),
          status: 'offline',
        });
      } else {
        await this.nodes.updateRoleAndToken(input.orgId, sourceNodeId, {
          role: 'worker',
          tokenHash: hashNodeToken(sourceToken),
        });
      }
      await this.nodes.updateRoleAndToken(input.orgId, input.targetNodeId, {
        role: 'relay',
        tokenHash: null,
      });
    });
    const token = randomUUID();
    const expiresAt = new Date(Date.now() + PROMOTE_TTL_MS).toISOString();
    this.sessions.create({
      token,
      orgId: input.orgId,
      targetNodeId: input.targetNodeId,
      newRelayUrl,
      sourceNodeId,
      sourceNodeName: host.name,
      sourceToken,
      expiresAt,
    });
    return {
      promoteToken: token,
      orgId: input.orgId,
      expiresAt,
      newRelayUrl,
    };
  }

  async exportDb(promoteToken: string): Promise<{ orgId: string; bytes: Uint8Array }> {
    const session = this.sessions.get(promoteToken);
    if (!session) {
      throw new PromoteInvalidException();
    }
    return { orgId: session.orgId, bytes: await this.nodes.exportDbBytes(session.orgId) };
  }

  async exportData(promoteToken: string): Promise<{ orgId: string; archivePath: string } | null> {
    const session = this.sessions.get(promoteToken);
    if (!session) {
      throw new PromoteInvalidException();
    }
    const dir = mkdtempSync(join(tmpdir(), 'harnesys-promote-'));
    const archivePath = join(dir, 'org-data.tgz');
    const packed = await this.dataPack.pack(
      { orgId: session.orgId, includeSourceIds: await this.includedSourceIds(session.orgId) },
      archivePath,
    );
    if (packed === null) {
      rmSync(dir, { recursive: true, force: true });
      return null;
    }
    return { orgId: session.orgId, archivePath };
  }

  private async includedSourceIds(orgId: string): Promise<ReadonlySet<string>> {
    const [sources, selection, workspace] = await Promise.all([
      this.sources.list(orgId),
      this.backupSelection.listForOrg(orgId),
      this.sources.findManagedWorkspace(orgId),
    ]);
    const excluded = new Set(selection.filter((row) => !row.include).map((row) => row.sourceId));
    const included = new Set(
      sources.filter((source) => !excluded.has(source.id)).map((source) => source.id),
    );
    if (workspace !== null) {
      included.add(workspace.id);
    }
    return included;
  }

  async exportIdentitySlice(orgId: string): Promise<IdentitySlice> {
    const memberships = await this.memberships.listByOrg(orgId);
    const users: UserRecord[] = [];
    for (const membership of memberships) {
      if (users.some((user) => user.id === membership.userId)) {
        continue;
      }
      const user = await this.users.findById(membership.userId);
      if (user) {
        users.push(user);
      }
    }
    return { users, memberships };
  }

  async importIdentitySlice(slice: IdentitySlice): Promise<void> {
    for (const user of slice.users) {
      await this.users.upsertSync(user);
      await this.identitySessions.revokeUserFamilies(user.id, new Date().toISOString(), 'promote');
    }
    for (const membership of slice.memberships) {
      await this.memberships.upsertSync(membership);
    }
  }

  async exportIdentitySliceForPromote(token: string): Promise<PromoteIdentitySliceResponse> {
    const session = this.sessions.get(token);
    if (!session) {
      throw new PromoteInvalidException();
    }
    const slice = await this.exportIdentitySlice(session.orgId);
    return { users: slice.users, memberships: slice.memberships };
  }

  private async importIdentitySliceTransfer(
    sourceRelayUrl: string,
    promoteToken: string,
  ): Promise<void> {
    let response: Response;
    try {
      response = await fetch(
        `${sourceRelayUrl}/api/fleet/promote/${encodeURIComponent(promoteToken)}/identity-slice`,
        { method: 'GET', signal: AbortSignal.timeout(60_000) },
      );
    } catch {
      throw new ValidationException('identity slice transfer failed: source relay not reachable');
    }
    if (!response.ok) {
      throw new PromoteInvalidException();
    }
    const slice = PromoteIdentitySliceResponseSchema.parse(await response.json());
    await this.importIdentitySlice(slice);
  }

  async accept(input: PromoteAcceptInput): Promise<PromoteAcceptResponse> {
    const sourceRelayUrl = input.sourceRelayUrl.trim().replace(/\/+$/, '');
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'worker') {
      throw new NotWorkerOrgException(input.orgId);
    }
    if (this.storage.mode() === 'postgres') {
      return await acceptPostgresPromotion(this.transferDeps(), input, entry);
    }
    let dbResponse: Response;
    try {
      dbResponse = await fetch(
        `${sourceRelayUrl}/api/fleet/promote/${encodeURIComponent(input.promoteToken)}/org.db`,
        { method: 'GET', signal: AbortSignal.timeout(60_000) },
      );
    } catch {
      throw new ValidationException(`source relay not reachable at ${sourceRelayUrl}`);
    }
    if (!dbResponse.ok) {
      throw new PromoteInvalidException();
    }
    const bytes = new Uint8Array(await dbResponse.arrayBuffer());
    await this.orgDb.teardown(input.orgId, async () => {
      await this.nodes.importDbBytes(input.orgId, bytes);
    });
    await this.importIdentitySliceTransfer(sourceRelayUrl, input.promoteToken);
    await importPromoteDataArchive(
      this.transferDeps(),
      input.orgId,
      sourceRelayUrl,
      input.promoteToken,
    );
    const ticketKey = await this.keys.rotate(input.orgId);
    const orgName = (await this.nodes.readOrgName(input.orgId)) ?? entry.name;
    this.identities.remove(input.orgId);
    this.store.upsert({
      orgId: input.orgId,
      name: orgName,
      description: entry.description ?? '',
      role: 'relay',
      relayUrl: null,
    });
    await notifyPromoteComplete(sourceRelayUrl, input.promoteToken, ticketKey);
    return { ok: true, orgId: input.orgId, role: 'relay' };
  }

  private transferDeps(): PromoteTransferDeps {
    return {
      nodes: this.nodes,
      identities: this.identities,
      store: this.store,
      machineConfig: this.machineConfig,
      dataPack: this.dataPack,
      keys: this.keys,
    };
  }

  async complete(body: PromoteCompleteBody): Promise<PromoteCompleteResponse> {
    const session = this.sessions.consume(body.promoteToken);
    if (!session) {
      throw new PromoteInvalidException();
    }
    const entry = this.store.get(session.orgId);
    if (!entry) {
      throw new OrgNotFoundException(session.orgId);
    }
    if (typeof body.ticketKey !== 'string' || !body.ticketKey) {
      throw new ValidationException('ticketKey is required to complete promote');
    }
    await this.revokeOrgSessionFamilies(session.orgId);
    this.identities.write({
      orgId: session.orgId,
      nodeId: session.sourceNodeId,
      nodeName: session.sourceNodeName,
      role: 'worker',
      relayUrl: session.newRelayUrl,
      token: session.sourceToken,
      ticketKey: body.ticketKey,
    });
    this.store.upsert({
      orgId: session.orgId,
      name: entry.name,
      description: entry.description ?? '',
      role: 'worker',
      relayUrl: session.newRelayUrl,
    });
    return {
      ok: true,
      orgId: session.orgId,
      role: 'worker',
      relayUrl: session.newRelayUrl,
    };
  }

  private async revokeOrgSessionFamilies(orgId: string): Promise<void> {
    for (const membership of await this.memberships.listByOrg(orgId)) {
      await this.identitySessions.revokeUserFamilies(
        membership.userId,
        new Date().toISOString(),
        'promote',
      );
    }
  }
}
