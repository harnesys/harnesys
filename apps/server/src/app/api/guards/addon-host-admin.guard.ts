import { Injectable } from '@harnesys/brix';
import { HostAdminGuard } from './host-admin.guard.ts';

/**
 * Host-wide addon administration (package install, host policy).
 * Enforces host-admin status backed by user.isHostAdmin rather than org roles.
 */
@Injectable()
export class AddonHostAdminGuard extends HostAdminGuard {}
