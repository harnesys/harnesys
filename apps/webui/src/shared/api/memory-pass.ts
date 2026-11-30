import {
  MEMORY_PASS_PROGRESS_EVENT,
  MEMORY_PASS_RESULT_EVENT,
  type MemoryOverviewAgentRow,
  type MemoryPassProgress,
  type MemoryPassResult,
  type MemoryTraceRow,
} from '@harnesys/contracts';
import { queryOptions } from '@tanstack/react-query';
import { ApiError, apiJson, apiUrl } from './client';
import { authenticatedFetch } from './session';
import { readSse } from './sse-read';

export function memoryRunPassStream(
  orgId: string,
  onProgress: (progress: MemoryPassProgress) => void,
  signal?: AbortSignal,
): Promise<MemoryPassResult> {
  return (async () => {
    const response = await authenticatedFetch(
      apiUrl(`/api/orgs/${encodeURIComponent(orgId)}/memory/run`),
      {
        method: 'POST',
        headers: new Headers({ Accept: 'text/event-stream' }),
        signal,
      },
    );
    if (!response.ok) {
      let message = response.statusText || 'Memory pass failed';
      try {
        const body = (await response.json()) as { message?: string };
        if (body.message) {
          message = body.message;
        }
      } catch {}
      throw new ApiError(response.status, message);
    }
    let result: MemoryPassResult | null = null;
    for await (const frame of readSse(response)) {
      if (frame.event === MEMORY_PASS_PROGRESS_EVENT) {
        onProgress(JSON.parse(frame.data) as MemoryPassProgress);
      } else if (frame.event === MEMORY_PASS_RESULT_EVENT) {
        result = JSON.parse(frame.data) as MemoryPassResult;
      } else if (frame.event === 'error') {
        const body = JSON.parse(frame.data) as { message?: string };
        throw new Error(body.message ?? 'Memory pass failed');
      }
    }
    if (result === null) {
      throw new Error('Memory pass stream ended without a result');
    }
    return result;
  })();
}

export function memoryOverviewQueryKey(orgId: string) {
  return ['orgs', orgId, 'memory', 'overview'] as const;
}

export function listMemoryOverview(orgId: string) {
  return apiJson<MemoryOverviewAgentRow[]>(
    `/api/orgs/${encodeURIComponent(orgId)}/memory/overview`,
  );
}

export function memoryOverviewQuery(orgId: string) {
  return queryOptions({
    queryKey: memoryOverviewQueryKey(orgId),
    queryFn: () => listMemoryOverview(orgId),
    staleTime: 30000,
    enabled: Boolean(orgId),
  });
}

export function memoryTracesQueryKey(orgId: string, agentId: string, limit?: number) {
  return ['orgs', orgId, 'agents', agentId, 'memory', 'traces', limit ?? 'all'] as const;
}

export function listMemoryTraces(orgId: string, agentId: string, limit?: number) {
  const suffix = limit === undefined ? '' : `?limit=${limit}`;
  return apiJson<MemoryTraceRow[]>(
    `/api/orgs/${encodeURIComponent(orgId)}/agents/${encodeURIComponent(agentId)}/memory/traces${suffix}`,
  );
}

export function memoryTracesQuery(orgId: string, agentId: string, limit?: number) {
  return queryOptions({
    queryKey: memoryTracesQueryKey(orgId, agentId, limit),
    queryFn: () => listMemoryTraces(orgId, agentId, limit),
    staleTime: 10000,
    enabled: Boolean(orgId && agentId),
  });
}

export function isAgentMemoryQuery(orgId: string) {
  return (queryKey: readonly unknown[]): boolean =>
    queryKey[0] === 'orgs' &&
    queryKey[1] === orgId &&
    queryKey[3] === 'agents' &&
    queryKey[4] === 'memory';
}
