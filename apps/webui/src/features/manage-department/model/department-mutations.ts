import type {
  AddDepartmentMemberBody,
  CreateDepartmentBody,
  DepartmentPublic,
  UpdateDepartmentBody,
  UpdateDepartmentMemberBody,
} from '@harnesys/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { toClientAgentFromPublic, useAgentStore } from '@/entities/agent';
import { toClientDepartment, useDepartmentStore } from '@/entities/department';
import {
  addDepartmentMemberInOrg,
  createDepartmentInOrg,
  deleteDepartmentInOrg,
  departmentChainsQueryKey,
  orgActorsQueryKey,
  orgDepartmentsQueryKey,
  removeDepartmentMemberInOrg,
  updateAgentInOrg,
  updateDepartmentInOrg,
  updateDepartmentMemberInOrg,
} from '@/shared/api';

function applyDepartmentRecord(queryClient: QueryClient, record: DepartmentPublic): void {
  useDepartmentStore.getState().upsert(toClientDepartment(record));
  queryClient.setQueryData<{ items: DepartmentPublic[] }>(
    orgDepartmentsQueryKey(record.orgId),
    (current) => {
      if (!current) {
        return { items: [record] };
      }
      const exists = current.items.some((item) => item.id === record.id);
      return {
        items: exists
          ? current.items.map((item) => (item.id === record.id ? record : item))
          : [...current.items, record],
      };
    },
  );
  void queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(record.orgId) });
  void queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(record.orgId) });
  void queryClient.invalidateQueries({ queryKey: departmentChainsQueryKey(record.orgId) });
}

export async function createDepartment(
  queryClient: QueryClient,
  orgId: string,
  body: CreateDepartmentBody,
) {
  const record = await createDepartmentInOrg(orgId, body);
  applyDepartmentRecord(queryClient, record);
  return record;
}

export async function updateDepartment(
  queryClient: QueryClient,
  orgId: string,
  departmentId: string,
  body: UpdateDepartmentBody,
) {
  const record = await updateDepartmentInOrg(orgId, departmentId, body);
  applyDepartmentRecord(queryClient, record);
  return record;
}

export async function deleteDepartment(
  queryClient: QueryClient,
  orgId: string,
  departmentId: string,
): Promise<void> {
  await deleteDepartmentInOrg(orgId, departmentId);
  useDepartmentStore.getState().remove(departmentId);
  queryClient.setQueryData<{ items: DepartmentPublic[] }>(
    orgDepartmentsQueryKey(orgId),
    (current) =>
      current ? { items: current.items.filter((item) => item.id !== departmentId) } : current,
  );
  void queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
  void queryClient.invalidateQueries({ queryKey: departmentChainsQueryKey(orgId) });
}

export async function addDepartmentMember(
  queryClient: QueryClient,
  orgId: string,
  departmentId: string,
  body: AddDepartmentMemberBody,
) {
  const record = await addDepartmentMemberInOrg(orgId, departmentId, body);
  applyDepartmentRecord(queryClient, record);
  return record;
}

export async function updateDepartmentMember(
  queryClient: QueryClient,
  orgId: string,
  departmentId: string,
  actorId: string,
  body: UpdateDepartmentMemberBody,
) {
  const record = await updateDepartmentMemberInOrg(orgId, departmentId, actorId, body);
  applyDepartmentRecord(queryClient, record);
  return record;
}

export async function removeDepartmentMember(
  queryClient: QueryClient,
  orgId: string,
  departmentId: string,
  actorId: string,
): Promise<void> {
  await removeDepartmentMemberInOrg(orgId, departmentId, actorId);
  void queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(orgId) });
  void queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
  void queryClient.invalidateQueries({ queryKey: departmentChainsQueryKey(orgId) });
}

export async function moveAgentToDepartment(
  queryClient: QueryClient,
  orgId: string,
  agentId: string,
  departmentId: string | null,
): Promise<void> {
  const record = await updateAgentInOrg(orgId, agentId, { departmentId });
  useAgentStore.getState().upsert(toClientAgentFromPublic(record));
  void queryClient.invalidateQueries({ queryKey: orgDepartmentsQueryKey(orgId) });
  void queryClient.invalidateQueries({ queryKey: orgActorsQueryKey(orgId) });
  void queryClient.invalidateQueries({ queryKey: departmentChainsQueryKey(orgId) });
}
