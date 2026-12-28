import type {
  CreateProjectSkillRequest,
  PackCatalogEntry as ProjectCapability,
  ProjectMcpConfigServer,
  ProjectMcpServer,
  ProjectRecord,
  ProjectSkill,
  ProjectTool,
  UpsertProjectMcpServerRequest,
} from '@harnesys/studio-shared';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { getActiveQueryClient } from '@/shared/lib/query-client';
import { getActiveOrgId } from './active-org';
import { ApiError } from './client';
import { projectQueryKey, resolveOrgId } from './project-base';
import type { Source, SourceCapabilities, SourceDistributionKind } from './sources';
import {
  detachSource,
  listSources,
  listSourcesQuery,
  renameSource,
  sourceBoundHostId,
} from './sources';

export * from './project-mcp';
export * from './project-skills';
export type {
  CreateProjectSkillRequest,
  ProjectCapability,
  ProjectMcpConfigServer,
  ProjectMcpServer,
  ProjectSkill,
  ProjectTool,
  UpsertProjectMcpServerRequest,
};
export { projectQueryKey, resolveOrgId };
export interface ProjectToolsResponse {
  tools: ProjectTool[];
}
export interface ProjectCapabilitiesResponse {
  capabilities: ProjectCapability[];
}

export type BridgedProject = Omit<ProjectRecord, 'path'> & {
  path: string | null;
  pathKind: 'local' | 'remote' | null;
  isDefault?: boolean;
  driver?: SourceDistributionKind;
  addonId?: string;
  activeBranch?: string;
  hostId?: string;
  connectionId?: string;
  capabilities: SourceCapabilities;
  uiVisibility?: 'org' | 'host';
  hasGit: boolean;
  gitRemote: string | null;
};

function toBridgedProject(source: Source): BridgedProject {
  return {
    id: source.id,
    name: source.name,
    path: source.path,
    pathKind: source.pathKind,
    createdAt: source.createdAt,
    color: null,
    isDefault: source.isDefault,
    driver: source.distribution.kind,
    addonId: source.distribution.kind === 'addon-cloud' ? source.distribution.addonId : undefined,
    hostId: sourceBoundHostId(source) ?? undefined,
    connectionId: source.distribution.kind === 'ssh' ? source.distribution.connectionId : undefined,
    capabilities: source.capabilities,
    uiVisibility: source.uiVisibility,
    activeBranch: source.vcs?.defaultBranch ?? undefined,
    hasGit: source.vcs !== null,
    gitRemote: source.vcs?.remoteUrl ?? null,
  };
}

async function fetchBridgedProjects(client?: QueryClient): Promise<BridgedProject[]> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(503, 'Organization is not activated yet');
  }
  const queryClient = client ?? getActiveQueryClient();
  if (!queryClient) {
    const { sources } = await listSources(orgId);
    return sources.map((source) => toBridgedProject(source));
  }
  const baseQuery = listSourcesQuery(orgId);
  const projectState = queryClient.getQueryState(projectQueryKey);
  const { sources } = await queryClient.fetchQuery(
    projectState?.isInvalidated ? { ...baseQuery, staleTime: 0 } : baseQuery,
  );
  return sources.map((source) => toBridgedProject(source));
}

export async function listProjects(): Promise<BridgedProject[]> {
  return fetchBridgedProjects();
}

export function pickProjectFolder(): Promise<{ path: string } | undefined> {
  return Promise.reject(new ApiError(501, 'Native folder picker not available yet'));
}
export async function updateProject(
  id: string,
  input: {
    name?: string;
    color?: string | null;
  },
): Promise<BridgedProject> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const name = input.name?.trim();
  if (!name) {
    throw new ApiError(400, 'Name is required');
  }
  const source = await renameSource(orgId, id, name);
  return toBridgedProject(source);
}
export async function deleteProject(id: string): Promise<void> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  await detachSource(orgId, id);
}
export async function wipeProject(
  id: string,
  _input: {
    wipeFolder?: boolean;
  } = {},
): Promise<void> {
  await deleteProject(id);
}
export const projectQuery = queryOptions({
  queryKey: projectQueryKey,
  queryFn: ({ client }) => fetchBridgedProjects(client),
});
export function projectToolsQueryKey(projectId: string) {
  return [...projectQueryKey, projectId, 'tools'] as const;
}
export function listProjectTools(_projectId: string): Promise<ProjectToolsResponse> {
  return Promise.resolve({ tools: [] });
}
export function projectToolsQuery(projectId: string) {
  return queryOptions({
    queryKey: projectToolsQueryKey(projectId),
    queryFn: () => listProjectTools(projectId),
    staleTime: 20000,
  });
}
export function projectCapabilitiesQueryKey(projectId: string) {
  return [...projectQueryKey, projectId, 'capabilities'] as const;
}
export function listProjectCapabilities(_projectId: string): Promise<ProjectCapabilitiesResponse> {
  return Promise.resolve({ capabilities: [] });
}
export function projectCapabilitiesQuery(projectId: string) {
  return queryOptions({
    queryKey: projectCapabilitiesQueryKey(projectId),
    queryFn: () => listProjectCapabilities(projectId),
    staleTime: 20000,
  });
}
