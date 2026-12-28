import { rmSync } from 'node:fs';
import { ForbiddenException, Inject, Injectable, Logger } from '@harnesys/brix';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { IdentityTransactionPort } from '../../domain/identity/identity-transaction.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { SessionStore } from '../../domain/identity/session-store.port.ts';
import { UserInviteStore } from '../../domain/identity/user-invite-repository.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';

export interface DeleteOrgInput {
  orgId: string;
  principal: Principal;
}

@Injectable()
export class DeleteOrgUseCase {
  private readonly logger: Logger;

  constructor(
    private readonly store: OrgMachineStore,
    private readonly layout: HostFsLayoutPort,
    private readonly hub: FleetHubPort,
    private readonly orgDb: OrgDbPort,
    private readonly memberships: MembershipRepository,
    private readonly sessions: SessionStore,
    private readonly orgSettings: OrgSettingsPort,
    @Inject(Logger) logger: Logger,
    private readonly pathOwners?: SourcePathOwnerPort,
    private readonly invites?: UserInviteStore,
    private readonly identityTransactions?: IdentityTransactionPort,
  ) {
    this.logger = logger.child('org-delete');
  }

  async execute(input: DeleteOrgInput): Promise<void> {
    const existing = this.store.get(input.orgId);
    // A worker machine has no relay-side org data to delete: leaving a worker
    // org drops the local machine entry and node identity, so any signed-in
    // user on that machine may do it (the UI exposes Leave to all members).
    const workerLeave = existing?.role === 'worker';
    if (!workerLeave && !authorize(input.principal, 'org.delete', { orgId: input.orgId })) {
      throw new ForbiddenException('org.delete capability is required');
    }
    if (!existing) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (existing.role === 'relay') {
      for (const nodeId of this.hub.peerNodeIds(input.orgId)) {
        try {
          await this.hub.routeCommand(input.orgId, nodeId, {
            type: 'ORG_DELETED',
            orgId: input.orgId,
          });
        } catch {
          // best-effort notify
        }
      }
    }
    await this.orgDb.remove(input.orgId);
    try {
      await this.orgDb.teardown(input.orgId, () => {
        this.store.remove(input.orgId);
        this.layout.removeOrgDir(input.orgId);
        this.layout.removeOrgDataDir(input.orgId);
      });
    } catch (error) {
      this.logger.error(
        { orgId: input.orgId, error },
        'org registry rows removed but local teardown failed',
      );
      throw error;
    }
    this.orgSettings.evict(input.orgId);
    await this.pathOwners?.releaseByOrg(input.orgId);
    rmSync(this.layout.nodeIdentityPath(input.orgId), { force: true });
    await this.cleanupIdentity(input.orgId);
  }

  private async cleanupIdentity(orgId: string): Promise<void> {
    // The org db is gone, so membership rows and pending invites are orphans
    // that would keep reviving the org in switchers and last-membership checks;
    // identity rows outlive org stores and must be swept atomically here.
    // Sessions are machine-wide, so revoke only for people left with no other
    // membership.
    const sweep = async (): Promise<void> => {
      const now = new Date().toISOString();
      await this.invites?.removePendingByOrg(orgId);
      for (const membership of await this.memberships.listByOrg(orgId)) {
        await this.memberships.remove(membership.userId, orgId);
        const remaining = await this.memberships.listByUser(membership.userId);
        if (remaining.length === 0) {
          await this.sessions.revokeUserFamilies(membership.userId, now, 'org_deleted');
        }
      }
    };
    if (this.identityTransactions !== undefined) {
      await this.identityTransactions.run(sweep);
    } else {
      await sweep();
    }
  }
}
