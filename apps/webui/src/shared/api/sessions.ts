import type { EntityColorOrHex } from '@harnesys/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { getActiveOrgId, subscribeActiveOrg } from './active-org';
import { apiJson } from './client';

export interface MySessionView {
  familyId: string;
  current: boolean;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  absoluteExpiresAt: string;
}

export type AccountRole = 'owner' | 'admin' | 'operator' | 'viewer' | 'custom';

export interface CurrentUserView {
  userId: string;
  login: string;
  name: string;
  avatar: string | null;
  color: EntityColorOrHex | null;
  role: AccountRole;
  capabilities: string[];
  twoFactorEnabled: boolean;
  screenLockTimeoutSec: number | null;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateProfileInput {
  name: string;
  avatar: string | null;
  color: EntityColorOrHex | null;
}

export function currentUserQueryRootKey(): readonly [string, string] {
  return ['session', 'me'] as const;
}

export function currentUserQueryKey(
  orgId: string | null,
): readonly [string, string, string | null] {
  return ['session', 'me', orgId] as const;
}

function useActiveOrgId(): string | null {
  return useSyncExternalStore(subscribeActiveOrg, getActiveOrgId, getActiveOrgId);
}

export function currentUserQuery(orgId: string | null = getActiveOrgId()) {
  return queryOptions({
    queryKey: currentUserQueryKey(orgId),
    queryFn: () =>
      apiJson<CurrentUserView>('/api/session/me', {
        headers: orgId ? { 'X-Org-Id': orgId } : undefined,
      }),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useCurrentUserQuery(options?: { enabled?: boolean; orgId?: string | null }) {
  const activeOrgId = useActiveOrgId();
  const orgId = options?.orgId !== undefined ? options.orgId : activeOrgId;
  return useQuery({
    ...currentUserQuery(orgId),
    enabled: options?.enabled ?? true,
  });
}

export function mySessionsQueryKey(): readonly [string, string] {
  return ['session', 'sessions'] as const;
}

export function listMySessions(): Promise<MySessionView[]> {
  return apiJson<MySessionView[]>('/api/session/sessions');
}

export function mySessionsQuery() {
  return queryOptions({
    queryKey: mySessionsQueryKey(),
    queryFn: () => listMySessions(),
    staleTime: 5000,
  });
}

export function changePassword(input: ChangePasswordInput): Promise<void> {
  return apiJson<void>('/api/session/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateProfile(input: UpdateProfileInput): Promise<CurrentUserView> {
  return apiJson<CurrentUserView>('/api/session/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function revokeMySession(familyId: string): Promise<void> {
  return apiJson<void>('/api/session/revoke', {
    method: 'POST',
    body: JSON.stringify({ familyId }),
  });
}

export function revokeAllMySessions(): Promise<void> {
  return apiJson<void>('/api/session/revoke-all', { method: 'POST' });
}
