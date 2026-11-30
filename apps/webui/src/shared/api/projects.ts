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
import { queryOptions } from '@tanstack/react-query';
import { getActiveOrgId } from './active-org';
import { ApiError } from './client';
import { listHosts } from './hosts';
import { projectQueryKey, resolveOrgId } from './project-base';
import type { HostView, Source, SourceCapabilities, SourceDistributionKind } from './sources';
import {
  attachLocalFolder,
  detachSource,
  listSources,
  renameSource,
  sourceBoundHostId,
  sourceDisplayPath,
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

export type BridgedProject = ProjectRecord & {
  managed?: boolean;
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

function toBridgedProject(source: Source, hosts: readonly HostView[] = []): BridgedProject {
  return {
    id: source.id,
    name: source.name,
    path: sourceDisplayPath(source, hosts),
    createdAt: source.createdAt,
    color: null,
    managed: source.managed,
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

export async function listProjects(): Promise<BridgedProject[]> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(503, 'Organization is not activated yet');
  }
  const { sources } = await listSources(orgId);
  const hosts = sources.some((source) => source.distribution.kind === 'ssh')
    ? await listHosts(orgId).catch(() => [])
    : [];
  return sources.map((source) => toBridgedProject(source, hosts));
}

export function pickProjectFolder(): Promise<{ path: string } | undefined> {
  return Promise.reject(new ApiError(501, 'Native folder picker not available yet'));
}
export async function createProject(input: {
  path?: string;
  name?: string;
  nodeId?: string;
}): Promise<BridgedProject> {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active org');
  }
  const path = input.path?.trim();
  if (!path) {
    throw new ApiError(400, 'Folder path is required');
  }
  const source = await attachLocalFolder(orgId, {
    absolutePath: path,
    ...(input.name?.trim() ? { name: input.name.trim() } : {}),
    ...(input.nodeId ? { hostId: input.nodeId } : {}),
  });
  return toBridgedProject(source);
}
export async function updateProject(
  id: string,
  input: {
    name?: string;
    path?: string;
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
  queryFn: listProjects,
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
