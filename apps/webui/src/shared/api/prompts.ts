import type {
  CreatePromptBody,
  ListPromptsResponse,
  Prompt,
  UpdatePromptBody,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { apiJson } from './client';

function promptsBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/prompts`;
}

export function promptsQueryKey(orgId: string, agentId?: string) {
  const base = ['orgs', orgId, 'prompts'] as const;
  return agentId ? ([...base, agentId] as const) : base;
}

export function fetchPrompts(orgId: string, agentId?: string): Promise<ListPromptsResponse> {
  const suffix = agentId ? `?agentId=${encodeURIComponent(agentId)}` : '';
  return apiJson<ListPromptsResponse>(`${promptsBase(orgId)}${suffix}`);
}

export function promptsQuery(orgId: string, agentId?: string) {
  return queryOptions({
    queryKey: promptsQueryKey(orgId, agentId),
    queryFn: () => fetchPrompts(orgId, agentId),
    enabled: Boolean(orgId),
  });
}

export function createPrompt(orgId: string, body: CreatePromptBody): Promise<Prompt> {
  return apiJson<Prompt>(promptsBase(orgId), {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updatePrompt(
  orgId: string,
  promptId: string,
  body: UpdatePromptBody,
): Promise<Prompt> {
  return apiJson<Prompt>(`${promptsBase(orgId)}/${encodeURIComponent(promptId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function deletePrompt(orgId: string, promptId: string): Promise<void> {
  return apiJson<void>(`${promptsBase(orgId)}/${encodeURIComponent(promptId)}`, {
    method: 'DELETE',
  });
}
