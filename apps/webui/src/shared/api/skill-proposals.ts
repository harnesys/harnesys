import type {
  GetSkillProposalResponse,
  ListSkillProposalsQuery,
  ListSkillProposalsResponse,
  RejectSkillProposalBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

function proposalsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/skill-proposals`;
}

export function skillProposalsQueryKey(orgId: string, query?: ListSkillProposalsQuery) {
  return [
    'orgs',
    orgId,
    'skill-proposals',
    query?.status ?? 'all',
    query?.skillName ?? 'all',
  ] as const;
}

export function skillProposalQueryKey(orgId: string, id: string) {
  return ['orgs', orgId, 'skill-proposals', 'item', id] as const;
}

export function listSkillProposals(orgId: string, query: ListSkillProposalsQuery = {}) {
  const search = new URLSearchParams();
  if (query.status !== undefined) {
    search.set('status', query.status);
  }
  if (query.skillName !== undefined) {
    search.set('skillName', query.skillName);
  }
  const suffix = search.toString();
  return apiJson<ListSkillProposalsResponse>(
    `${proposalsBase(orgId)}${suffix ? `?${suffix}` : ''}`,
  );
}

export function skillProposalsQuery(orgId: string, query: ListSkillProposalsQuery = {}) {
  return queryOptions({
    queryKey: skillProposalsQueryKey(orgId, query),
    queryFn: () => listSkillProposals(orgId, query),
    enabled: Boolean(orgId),
  });
}

export function getSkillProposal(orgId: string, id: string) {
  return apiJson<GetSkillProposalResponse>(`${proposalsBase(orgId)}/${encodeURIComponent(id)}`);
}

export function skillProposalQuery(orgId: string, id: string) {
  return queryOptions({
    queryKey: skillProposalQueryKey(orgId, id),
    queryFn: () => getSkillProposal(orgId, id),
    enabled: Boolean(orgId) && Boolean(id),
  });
}

export function approveSkillProposal(orgId: string, id: string) {
  return apiJson<GetSkillProposalResponse>(
    `${proposalsBase(orgId)}/${encodeURIComponent(id)}/approve`,
    { method: 'POST' },
  );
}

export function rejectSkillProposal(orgId: string, id: string, body: RejectSkillProposalBody = {}) {
  return apiJson<GetSkillProposalResponse>(
    `${proposalsBase(orgId)}/${encodeURIComponent(id)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}
