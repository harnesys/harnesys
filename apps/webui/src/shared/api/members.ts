import type { EntityColorOrHex } from '@harnesys/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { apiJson } from './client';
import { currentUserQuery } from './sessions';

export interface MemberView {
  userId: string;
  login: string;
  name: string;
  color: EntityColorOrHex | null;
  capabilities: string[];
  updatedAt: string;
}

export interface IssuedMemberInvite {
  inviteId: string;
  code: string;
}

export type MemberInviteStatus = 'active' | 'expired' | 'accepted';

export interface MemberInviteView {
  inviteId: string;
  code: string | null;
  capabilities: string[];
  createdAt: string | null;
  expiresAt: string;
  usedAt: string | null;
  createdBy: string;
  status: MemberInviteStatus;
}

export interface MemberPatchResult {
  userId: string;
  orgId: string;
  capabilities: string[];
  updatedAt: string;
}

export const MEMBER_CAPABILITIES = [
  'org.read',
  'org.update',
  'org.delete',
  'member.read',
  'member.invite',
  'member.manage',
  'fleet.read',
  'fleet.invite',
  'fleet.manage',
  'host.promote',
  'desk.read',
  'desk.write',
  'run.start',
  'run.cancel',
  'source.read',
  'source.write',
  'secret.read',
  'secret.write',
  'terminal.open',
  'terminal.open:ro',
  'agent.manage',
  'schedule.manage',
] as const;

export type MemberCapability = (typeof MEMBER_CAPABILITIES)[number];

export type InvitePreset = 'owner' | 'admin' | 'operator' | 'viewer' | 'custom';

export const INVITE_PRESETS: Record<
  'owner' | 'admin' | 'operator' | 'viewer',
  readonly MemberCapability[]
> = {
  owner: MEMBER_CAPABILITIES,
  admin: MEMBER_CAPABILITIES.filter((capability) => !isOwnerOnly(capability)),
  operator: MEMBER_CAPABILITIES.filter((capability) => isOperatorCapability(capability)),
  viewer: MEMBER_CAPABILITIES.filter((capability) => isViewerCapability(capability)),
};

function isOwnerOnly(capability: MemberCapability): boolean {
  return capability === 'org.delete' || capability === 'host.promote';
}

function isOperatorCapability(capability: MemberCapability): boolean {
  return !(
    capability.startsWith('secret.') ||
    capability.startsWith('member.') ||
    capability.startsWith('fleet.') ||
    capability === 'host.promote' ||
    capability === 'org.update' ||
    capability === 'org.delete'
  );
}

function isViewerCapability(capability: MemberCapability): boolean {
  return (
    capability === 'org.read' ||
    capability === 'desk.read' ||
    capability === 'source.read' ||
    capability === 'terminal.open:ro'
  );
}

export function membersQueryKey(orgId: string): readonly [string, string, string] {
  return ['orgs', orgId, 'members'] as const;
}

export function listMembers(orgId: string): Promise<MemberView[]> {
  return apiJson<MemberView[]>(`/api/orgs/${encodeURIComponent(orgId)}/members`);
}

export function membersQuery(orgId: string) {
  return queryOptions({
    queryKey: membersQueryKey(orgId),
    queryFn: () => listMembers(orgId),
    enabled: Boolean(orgId),
    staleTime: 5 * 60_000,
  });
}

export function useMyColor(): EntityColorOrHex | null {
  return useQuery(currentUserQuery()).data?.color ?? null;
}

export function useUserColor(userId: string | null | undefined): EntityColorOrHex | null {
  const me = useQuery(currentUserQuery());
  const orgId = getActiveOrgId();
  const members = useQuery({ ...membersQuery(orgId ?? ''), enabled: Boolean(orgId && userId) });
  if (!userId) {
    return null;
  }
  if (userId === me.data?.userId) {
    return me.data?.color ?? null;
  }
  return members.data?.find((member) => member.userId === userId)?.color ?? null;
}

export function memberInvitesQueryKey(orgId: string): readonly [string, string, string] {
  return ['orgs', orgId, 'member-invites'] as const;
}

export function listMemberInvites(orgId: string): Promise<MemberInviteView[]> {
  return apiJson<MemberInviteView[]>(`/api/orgs/${encodeURIComponent(orgId)}/members/invites`);
}

export function revokeMemberInvite(orgId: string, inviteId: string): Promise<void> {
  return apiJson<void>(
    `/api/orgs/${encodeURIComponent(orgId)}/members/invites/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' },
  );
}

export function memberInvitesQuery(orgId: string) {
  return queryOptions({
    queryKey: memberInvitesQueryKey(orgId),
    queryFn: () => listMemberInvites(orgId),
    enabled: Boolean(orgId),
    staleTime: 5000,
  });
}

export function issueMemberInvite(
  orgId: string,
  capabilities: string[],
): Promise<IssuedMemberInvite> {
  return apiJson<IssuedMemberInvite>(`/api/orgs/${encodeURIComponent(orgId)}/members/invites`, {
    method: 'POST',
    body: JSON.stringify({ capabilities }),
  });
}

export function updateMember(
  orgId: string,
  userId: string,
  capabilities: string[],
): Promise<MemberPatchResult> {
  return apiJson<MemberPatchResult>(
    `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
    { method: 'PATCH', body: JSON.stringify({ capabilities }) },
  );
}

export interface DepartureUnitRef {
  id: string;
  name: string;
  role: 'lead' | 'deputy' | 'member';
  isPrimary: boolean;
}

export interface DepartureEscalationStepRef {
  policyId: string;
  policyName: string;
  event: string;
  position: number;
  enabled: boolean;
}

export interface MemberDepartureImpact {
  actorId: string | null;
  units: DepartureUnitRef[];
  openAssignments: number;
  ownedAgents: { id: string; name: string }[];
  chatThreads: number;
  ownedChatThreads: number;
  escalationSteps: DepartureEscalationStepRef[];
}

export function getMemberDepartureImpact(
  orgId: string,
  userId: string,
): Promise<MemberDepartureImpact> {
  return apiJson<MemberDepartureImpact>(
    `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/departure-impact`,
  );
}

export function removeMember(orgId: string, userId: string, acknowledge: boolean): Promise<void> {
  const query = acknowledge ? '?acknowledge=true' : '';
  return apiJson<void>(
    `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}${query}`,
    { method: 'DELETE' },
  );
}

export interface ResetMemberPasswordResult {
  userId: string;
  temporaryPassword: string;
}

export function resetMemberPassword(
  orgId: string,
  userId: string,
): Promise<ResetMemberPasswordResult> {
  return apiJson<ResetMemberPasswordResult>(
    `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}/reset-password`,
    { method: 'POST' },
  );
}

export interface AcceptedMemberInvite {
  userId: string;
  orgId: string;
}

export interface MemberInvitePreview {
  orgId: string;
  capabilities: string[];
  expiresAt: string;
}

export function previewMemberInvite(code: string): Promise<MemberInvitePreview> {
  return apiJson<MemberInvitePreview>('/api/invites/preview', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function acceptMemberInvite(input: {
  code: string;
  login: string;
  password: string;
}): Promise<AcceptedMemberInvite> {
  return apiJson<AcceptedMemberInvite>('/api/invites/accept', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
