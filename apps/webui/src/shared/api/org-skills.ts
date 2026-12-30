import type {
  CreateOrgSkillBody,
  CreateOrgSkillResponse,
  DiscoverSkillsBody,
  DiscoverSkillsResponse,
  GetOrgSkillResponse,
  GetOrgSkillVersionResponse,
  InstallSkillsBody,
  InstallSkillsResponse,
  ListEffectiveSkillsResponse,
  ListOrgSkillsResponse,
  ListOrgSkillVersionsResponse,
  OrgSettings,
  OrgSettingsPatch,
  OrgSkillDiffResponse,
  RollbackOrgSkillBody,
  SkillSearchResponse,
  UpdateOrgSkillBody,
  UpdateOrgSkillResponse,
} from '@harnesys/contracts';
import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { apiJson } from './client';
import { watchSkillsChanged } from './events';

export type {
  CreateOrgSkillBody,
  CreateOrgSkillResponse,
  DiscoverSkillsBody,
  DiscoverSkillsResponse,
  GetOrgSkillResponse,
  GetOrgSkillVersionResponse,
  InstallSkillsBody,
  InstallSkillsResponse,
  ListEffectiveSkillsResponse,
  ListOrgSkillsResponse,
  ListOrgSkillVersionsResponse,
  OrgSettings,
  OrgSettingsPatch,
  OrgSkillDiffResponse,
  RollbackOrgSkillBody,
  SkillSearchResponse,
  UpdateOrgSkillBody,
  UpdateOrgSkillResponse,
};

function skillsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/skills`;
}

function personalSkillsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/me/skills`;
}

function orgBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}`;
}

export function orgSkillsQueryKey(orgId: string) {
  return ['orgs', orgId, 'skills'] as const;
}

export function effectiveSkillsQueryKey(orgId: string, agentId: string) {
  return ['orgs', orgId, 'skills', 'effective', agentId] as const;
}

export function orgSettingsQueryKey(orgId: string) {
  return ['orgs', orgId, 'settings'] as const;
}

export function listOrgSkills(orgId: string) {
  return apiJson<ListOrgSkillsResponse>(skillsBase(orgId));
}

export function orgSkillsQuery(orgId: string) {
  return queryOptions({
    queryKey: orgSkillsQueryKey(orgId),
    queryFn: () => listOrgSkills(orgId),
    enabled: Boolean(orgId),
    staleTime: 60_000,
  });
}

export function effectiveSkills(orgId: string, agentId: string) {
  return apiJson<ListEffectiveSkillsResponse>(
    `${skillsBase(orgId)}/effective?agentId=${encodeURIComponent(agentId)}`,
  );
}

export function effectiveSkillsQuery(orgId: string, agentId: string) {
  return queryOptions({
    queryKey: effectiveSkillsQueryKey(orgId, agentId),
    queryFn: () => effectiveSkills(orgId, agentId),
    enabled: Boolean(orgId) && Boolean(agentId),
    staleTime: 60_000,
  });
}

export function getOrgSettings(orgId: string) {
  return apiJson<OrgSettings>(`${orgBase(orgId)}/settings`);
}

export function orgSettingsQuery(orgId: string) {
  return queryOptions({
    queryKey: orgSettingsQueryKey(orgId),
    queryFn: () => getOrgSettings(orgId),
    enabled: Boolean(orgId),
  });
}

export function patchOrgSettings(orgId: string, patch: OrgSettingsPatch) {
  return apiJson<OrgSettings>(`${orgBase(orgId)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function createOrgSkill(orgId: string, body: CreateOrgSkillBody) {
  return apiJson<CreateOrgSkillResponse>(skillsBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createPersonalSkill(orgId: string, body: CreateOrgSkillBody) {
  return apiJson<CreateOrgSkillResponse>(personalSkillsBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function getPersonalSkill(orgId: string, name: string) {
  return apiJson<GetOrgSkillResponse>(`${personalSkillsBase(orgId)}/${encodeURIComponent(name)}`);
}

export function personalSkillDetailQueryKey(orgId: string, name: string) {
  return ['orgs', orgId, 'me-skills', 'detail', name] as const;
}

export function updatePersonalSkill(orgId: string, name: string, body: UpdateOrgSkillBody) {
  return apiJson<UpdateOrgSkillResponse>(
    `${personalSkillsBase(orgId)}/${encodeURIComponent(name)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );
}

export function deletePersonalSkill(orgId: string, name: string) {
  return apiJson<void>(`${personalSkillsBase(orgId)}/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
}

export function getOrgSkill(orgId: string, name: string) {
  return apiJson<GetOrgSkillResponse>(`${skillsBase(orgId)}/${encodeURIComponent(name)}`);
}

export function orgSkillDetailQueryKey(orgId: string, name: string) {
  return ['orgs', orgId, 'skills', 'detail', name] as const;
}

export function updateOrgSkill(orgId: string, name: string, body: UpdateOrgSkillBody) {
  return apiJson<UpdateOrgSkillResponse>(`${skillsBase(orgId)}/${encodeURIComponent(name)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function listOrgSkillVersions(orgId: string, name: string) {
  return apiJson<ListOrgSkillVersionsResponse>(
    `${skillsBase(orgId)}/${encodeURIComponent(name)}/versions`,
  );
}

export function orgSkillVersionsQueryKey(orgId: string, name: string) {
  return ['orgs', orgId, 'skills', 'versions', name] as const;
}

export function getOrgSkillVersion(orgId: string, name: string, version: number) {
  return apiJson<GetOrgSkillVersionResponse>(
    `${skillsBase(orgId)}/${encodeURIComponent(name)}/versions/${version}`,
  );
}

export function diffOrgSkillVersions(orgId: string, name: string, from: number, to: number) {
  return apiJson<OrgSkillDiffResponse>(
    `${skillsBase(orgId)}/${encodeURIComponent(name)}/diff?from=${from}&to=${to}`,
  );
}

export function rollbackOrgSkill(orgId: string, name: string, body: RollbackOrgSkillBody) {
  return apiJson<UpdateOrgSkillResponse>(
    `${skillsBase(orgId)}/${encodeURIComponent(name)}/rollback`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export function deleteOrgSkill(orgId: string, name: string) {
  return apiJson<void>(`${skillsBase(orgId)}/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
}

export function discoverSkills(orgId: string, body: DiscoverSkillsBody) {
  return apiJson<DiscoverSkillsResponse>(`${skillsBase(orgId)}/discover`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function installSkills(orgId: string, body: InstallSkillsBody) {
  return apiJson<InstallSkillsResponse>(`${skillsBase(orgId)}/install`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateInstalledSkill(orgId: string, name: string) {
  return apiJson<CreateOrgSkillResponse>(
    `${skillsBase(orgId)}/${encodeURIComponent(name)}/update`,
    {
      method: 'POST',
    },
  );
}

export function restoreSystemSkill(name: string) {
  return apiJson<CreateOrgSkillResponse>(
    `/api/host/system-skills/${encodeURIComponent(name)}/restore`,
    { method: 'POST' },
  );
}

export function searchSkills(query: string) {
  return apiJson<SkillSearchResponse>(`/api/skills/search?q=${encodeURIComponent(query)}`);
}

export function skillSearchQuery(query: string) {
  const trimmed = query.trim();
  return queryOptions({
    queryKey: ['skills', 'search', trimmed] as const,
    queryFn: () => searchSkills(trimmed),
    enabled: trimmed.length >= 2,
    staleTime: 60_000,
    retry: false,
  });
}

export function reloadOrgSkills(orgId: string) {
  return apiJson<ListOrgSkillsResponse>(`${skillsBase(orgId)}/reload`, {
    method: 'POST',
  });
}

export function useSkillsChangedWatch(orgId: string, onEvent?: () => void) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!orgId) {
      return;
    }
    return watchSkillsChanged((frame) => {
      if (frame.orgId !== orgId) {
        return;
      }
      if (onEvent) {
        onEvent();
        return;
      }
      queryClient.setQueryData(orgSkillsQueryKey(orgId), { skills: frame.skills });
    }, orgId);
  }, [orgId, onEvent, queryClient]);
}
