import { Injectable } from '@harnesys/brix';
import { OrgUpdateGuard } from './org-update.guard.ts';

/**
 * Mutating org-scoped addon actions require the org admin role: the
 * `org.update` capability covers owner and admin role presets.
 */
@Injectable()
export class AddonOrgAdminGuard extends OrgUpdateGuard {}
