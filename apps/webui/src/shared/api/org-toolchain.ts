import type {
  ToolchainDiscovery,
  ToolchainLanguage,
  ToolchainRuntimeMutationResponse,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export type { ToolchainDiscovery, ToolchainRuntimeMutationResponse };

export function orgToolchainQueryKey(orgId: string) {
  return ['orgs', orgId, 'toolchain'] as const;
}

function toolchainBase(orgId: string) {
  return `/api/orgs/${encodeURIComponent(orgId)}/toolchain`;
}

function runtimeBase(orgId: string, language: ToolchainLanguage, runtimeId: string) {
  return `${toolchainBase(orgId)}/runtimes/${encodeURIComponent(language)}/${encodeURIComponent(runtimeId)}`;
}

export function getOrgToolchain(orgId: string) {
  return apiJson<ToolchainDiscovery>(toolchainBase(orgId));
}

export function orgToolchainQuery(orgId: string) {
  return queryOptions({
    queryKey: orgToolchainQueryKey(orgId),
    queryFn: () => getOrgToolchain(orgId),
    enabled: Boolean(orgId),
  });
}

export function refreshOrgToolchain(orgId: string): Promise<ToolchainDiscovery> {
  return apiJson<ToolchainDiscovery>(`${toolchainBase(orgId)}/refresh`, { method: 'POST' });
}

export function installOrgRuntime(
  orgId: string,
  language: ToolchainLanguage,
  version: string,
): Promise<ToolchainRuntimeMutationResponse> {
  return apiJson<ToolchainRuntimeMutationResponse>(`${toolchainBase(orgId)}/runtimes`, {
    method: 'POST',
    body: JSON.stringify({ language, version }),
  });
}

export function reinstallOrgRuntime(
  orgId: string,
  language: ToolchainLanguage,
  runtimeId: string,
): Promise<ToolchainRuntimeMutationResponse> {
  return apiJson<ToolchainRuntimeMutationResponse>(
    `${runtimeBase(orgId, language, runtimeId)}/reinstall`,
    {
      method: 'POST',
    },
  );
}

export function updateOrgRuntime(
  orgId: string,
  language: ToolchainLanguage,
  runtimeId: string,
): Promise<ToolchainRuntimeMutationResponse> {
  return apiJson<ToolchainRuntimeMutationResponse>(
    `${runtimeBase(orgId, language, runtimeId)}/update`,
    {
      method: 'POST',
    },
  );
}

export function removeOrgRuntime(
  orgId: string,
  language: ToolchainLanguage,
  runtimeId: string,
): Promise<void> {
  return apiJson<void>(runtimeBase(orgId, language, runtimeId), { method: 'DELETE' });
}
