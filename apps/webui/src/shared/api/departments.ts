import type {
  AddDepartmentMemberBody,
  CreateDepartmentBody,
  DepartmentChainMode,
  DepartmentChainResponse,
  DepartmentMemberPublic,
  DepartmentPublic,
  ListDepartmentsResponse,
  UpdateDepartmentBody,
  UpdateDepartmentMemberBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type {
  AddDepartmentMemberBody,
  CreateDepartmentBody,
  DepartmentChainMode,
  DepartmentChainResponse,
  DepartmentMemberPublic,
  DepartmentPublic,
  UpdateDepartmentBody,
  UpdateDepartmentMemberBody,
};

function departmentsBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/departments`;
}

export function fetchOrgDepartments(orgId: string) {
  return apiJson<ListDepartmentsResponse>(departmentsBase(orgId));
}

export function orgDepartmentsQueryKey(orgId: string) {
  return ['orgs', orgId, 'departments'] as const;
}

export function orgDepartmentsQuery(orgId: string) {
  return queryOptions({
    queryKey: orgDepartmentsQueryKey(orgId),
    queryFn: () => fetchOrgDepartments(orgId),
    enabled: Boolean(orgId),
  });
}

export function createDepartmentInOrg(orgId: string, body: CreateDepartmentBody) {
  return apiJson<DepartmentPublic>(departmentsBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateDepartmentInOrg(
  orgId: string,
  departmentId: string,
  body: UpdateDepartmentBody,
) {
  return apiJson<DepartmentPublic>(
    `${departmentsBase(orgId)}/${encodeURIComponent(departmentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );
}

export function deleteDepartmentInOrg(orgId: string, departmentId: string) {
  return apiJson<void>(`${departmentsBase(orgId)}/${encodeURIComponent(departmentId)}`, {
    method: 'DELETE',
  });
}

export function addDepartmentMemberInOrg(
  orgId: string,
  departmentId: string,
  body: AddDepartmentMemberBody,
) {
  return apiJson<DepartmentPublic>(
    `${departmentsBase(orgId)}/${encodeURIComponent(departmentId)}/members`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export function updateDepartmentMemberInOrg(
  orgId: string,
  departmentId: string,
  actorId: string,
  body: UpdateDepartmentMemberBody,
) {
  return apiJson<DepartmentPublic>(
    `${departmentsBase(orgId)}/${encodeURIComponent(departmentId)}/members/${encodeURIComponent(actorId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );
}

export function removeDepartmentMemberInOrg(orgId: string, departmentId: string, actorId: string) {
  return apiJson<void>(
    `${departmentsBase(orgId)}/${encodeURIComponent(departmentId)}/members/${encodeURIComponent(actorId)}`,
    { method: 'DELETE' },
  );
}

export function fetchDepartmentChain(
  orgId: string,
  departmentId: string,
  mode: DepartmentChainMode,
) {
  const params = new URLSearchParams({ mode });
  return apiJson<DepartmentChainResponse>(
    `${departmentsBase(orgId)}/${encodeURIComponent(departmentId)}/chain?${params.toString()}`,
  );
}

export function departmentChainQueryKey(
  orgId: string,
  departmentId: string,
  mode: DepartmentChainMode,
) {
  return ['orgs', orgId, 'department-chains', departmentId, mode] as const;
}

export function departmentChainsQueryKey(orgId: string) {
  return ['orgs', orgId, 'department-chains'] as const;
}

export function departmentChainQuery(
  orgId: string,
  departmentId: string,
  mode: DepartmentChainMode,
) {
  return queryOptions({
    queryKey: departmentChainQueryKey(orgId, departmentId, mode),
    queryFn: () => fetchDepartmentChain(orgId, departmentId, mode),
    enabled: Boolean(orgId && departmentId),
    staleTime: 5000,
  });
}
