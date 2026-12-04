import { queryOptions } from '@tanstack/react-query';
import { listInvites } from '@/shared/api/fleet';

export function hostInvitesQueryKey(orgId: string) {
  return ['hosts', orgId, 'invites'] as const;
}

export function hostInvitesQuery(orgId: string) {
  return queryOptions({
    queryKey: hostInvitesQueryKey(orgId),
    queryFn: () => listInvites(orgId),
  });
}

export function joinCardText(input: { relayUrl: string; orgId: string; code: string }): string {
  return `Relay URL: ${input.relayUrl}\nOrg ID: ${input.orgId}\nInvite code: ${input.code}`;
}
