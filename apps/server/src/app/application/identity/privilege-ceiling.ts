import { ForbiddenException } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';

export const HOST_PROMOTE_CAPABILITY = 'host.promote';

export function stripHostPromote(capabilities: readonly string[]): string[] {
  return capabilities.filter((capability) => capability !== HOST_PROMOTE_CAPABILITY);
}

/**
 * Ensures requested org membership or invite capabilities never include
 * host.promote and, for user principals, are a subset of the caller's own
 * capabilities.
 */
export function assertGrantableCapabilities(
  capabilities: readonly string[],
  principal?: Principal,
): void {
  if (capabilities.includes(HOST_PROMOTE_CAPABILITY)) {
    throw new ForbiddenException(
      'host.promote cannot be granted via organization memberships or invites',
    );
  }
  if (principal === undefined || principal.kind !== 'user') {
    return;
  }
  const held = new Set(principal.capabilities);
  const missing = capabilities.filter((capability) => !held.has(capability));
  if (missing.length > 0) {
    throw new ForbiddenException('Cannot grant capabilities you do not hold', {
      missingCapabilities: missing,
    });
  }
}

/**
 * Ensures a user principal holds every org capability currently assigned to a
 * target member before modifying, removing, or resetting that member.
 * Host admins bypass this org-capability dominance check.
 */
export function assertCanManageTargetCapabilities(
  principal: Principal | undefined,
  targetCapabilities: readonly string[],
): void {
  if (principal === undefined || principal.kind !== 'user') {
    return;
  }
  if (principal.isHostAdmin === true) {
    return;
  }
  const held = new Set(principal.capabilities);
  const unheld = stripHostPromote(targetCapabilities).filter((capability) => !held.has(capability));
  if (unheld.length > 0) {
    throw new ForbiddenException('Cannot manage a member with capabilities you do not hold');
  }
}
