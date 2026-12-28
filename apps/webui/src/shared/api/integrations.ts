import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

export interface McpTokenScopes {
  allowTools?: string[];
  denyTools?: string[];
}

export interface McpTokenRecord {
  id: string;
  orgId: string;
  agentId: string;
  threadId?: string;
  label: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  scopes: McpTokenScopes;
}

export interface ListMcpTokensResponse {
  tokens: McpTokenRecord[];
}

export interface IssueMcpTokenInput {
  agentId: string;
  label?: string;
  scopes?: McpTokenScopes;
}

export interface IssueMcpTokenResponse {
  token: string;
  record: McpTokenRecord;
}

export interface RevokeMcpTokenResponse {
  ok: boolean;
}

export interface A2ATokenRecord {
  id: string;
  orgId: string;
  agentId: string;
  subjectUserId: string;
  label: string | null;
  capabilities: string[];
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface ListA2ATokensResponse {
  tokens: A2ATokenRecord[];
}

export interface IssueA2ATokenInput {
  label?: string;
}

export interface IssueA2ATokenResponse {
  token: string;
  record: A2ATokenRecord;
}

export interface RevokeA2ATokenResponse {
  ok: boolean;
}

function orgBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}`;
}

function mcpTokensBase(orgId: string): string {
  return `${orgBase(orgId)}/mcp-tokens`;
}

function a2aTokensBase(orgId: string, agentId: string): string {
  return `${orgBase(orgId)}/agents/${encodeURIComponent(agentId)}/a2a-tokens`;
}

export function mcpTokensQueryKey(orgId: string) {
  return ['orgs', orgId, 'mcp-tokens'] as const;
}

export function listMcpTokens(orgId: string): Promise<ListMcpTokensResponse> {
  return apiJson<ListMcpTokensResponse>(mcpTokensBase(orgId));
}

export function mcpTokensQuery(orgId: string) {
  return queryOptions({
    queryKey: mcpTokensQueryKey(orgId),
    queryFn: () => listMcpTokens(orgId),
    enabled: Boolean(orgId),
  });
}

export function issueMcpToken(
  orgId: string,
  input: IssueMcpTokenInput,
): Promise<IssueMcpTokenResponse> {
  const label = input.label?.trim();
  const scopes: McpTokenScopes = {
    ...(input.scopes?.allowTools && input.scopes.allowTools.length > 0
      ? { allowTools: input.scopes.allowTools }
      : {}),
    ...(input.scopes?.denyTools && input.scopes.denyTools.length > 0
      ? { denyTools: input.scopes.denyTools }
      : {}),
  };
  return apiJson<IssueMcpTokenResponse>(mcpTokensBase(orgId), {
    method: 'POST',
    body: JSON.stringify({
      agentId: input.agentId,
      ...(label ? { label } : {}),
      ...(Object.keys(scopes).length > 0 ? { scopes } : {}),
    }),
  });
}

export function revokeMcpToken(orgId: string, tokenId: string): Promise<RevokeMcpTokenResponse> {
  return apiJson<RevokeMcpTokenResponse>(`${mcpTokensBase(orgId)}/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
  });
}

export function a2aTokensQueryKey(orgId: string, agentId: string) {
  return ['orgs', orgId, 'agents', agentId, 'a2a-tokens'] as const;
}

export function listA2ATokens(orgId: string, agentId: string): Promise<ListA2ATokensResponse> {
  return apiJson<ListA2ATokensResponse>(a2aTokensBase(orgId, agentId));
}

export function a2aTokensQuery(orgId: string, agentId: string) {
  return queryOptions({
    queryKey: a2aTokensQueryKey(orgId, agentId),
    queryFn: () => listA2ATokens(orgId, agentId),
    enabled: Boolean(orgId && agentId),
  });
}

export function issueA2AToken(
  orgId: string,
  agentId: string,
  input: IssueA2ATokenInput = {},
): Promise<IssueA2ATokenResponse> {
  const label = input.label?.trim();
  return apiJson<IssueA2ATokenResponse>(a2aTokensBase(orgId, agentId), {
    method: 'POST',
    body: JSON.stringify(label ? { label } : {}),
  });
}

export function revokeA2AToken(
  orgId: string,
  agentId: string,
  tokenId: string,
): Promise<RevokeA2ATokenResponse> {
  return apiJson<RevokeA2ATokenResponse>(
    `${a2aTokensBase(orgId, agentId)}/${encodeURIComponent(tokenId)}`,
    { method: 'DELETE' },
  );
}
