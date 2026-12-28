import { ConflictException } from '@harnesys/brix';
import type { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';

const ORG_DELETE = 'org.delete';
export const ORG_OWNER_ADVISORY_LOCK_NAMESPACE = 'harnesys_org_owners';

export interface LastOwnerGuardInput {
  orgId: string;
  userId: string;
  targetIsOwner: boolean;
  nextHasOrgDelete: boolean;
}

export async function assertOwnerRemains(
  memberships: MembershipRepository,
  input: LastOwnerGuardInput,
): Promise<void> {
  if (!input.targetIsOwner || input.nextHasOrgDelete) {
    return;
  }
  const others = (await memberships.listByOrg(input.orgId)).filter(
    (membership) =>
      membership.userId !== input.userId && membership.capabilities.includes(ORG_DELETE),
  );
  if (others.length > 0) {
    return;
  }
  throw new ConflictException(
    'Cannot remove or demote the last owner: grant org.delete to another member first, then retry.',
    { userId: input.userId, capability: ORG_DELETE },
  );
}
