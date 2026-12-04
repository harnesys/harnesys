import { randomUUID } from 'node:crypto';
import type { WorkerOrgOperation, WorkerOrgOperationResponse } from '@harnesys/contracts';

export interface RelayOperationClientDeps {
  relayUrl: string;
  orgId: string;
  token: string;
  runId: string;
  fetchImpl?: typeof fetch;
}

export async function postWorkerOrgOperation(
  deps: RelayOperationClientDeps,
  operation: WorkerOrgOperation,
): Promise<unknown> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const base = deps.relayUrl.replace(/\/+$/, '');
  const response = await fetchImpl(`${base}/api/fleet/worker/org-operation`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${deps.token}`,
      'Content-Type': 'application/json',
      'X-Org-Id': deps.orgId,
    },
    body: JSON.stringify({
      runId: deps.runId,
      operationId: randomUUID(),
      operation,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(await failureMessage(response));
  }
  const body = (await response.json()) as WorkerOrgOperationResponse;
  return body.result;
}

async function failureMessage(response: Response): Promise<string> {
  const statusLine = `worker org operation failed: HTTP ${response.status}`;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return statusLine;
  }
  if (typeof payload !== 'object' || payload === null) {
    return statusLine;
  }
  const error = payload as { errorCode?: unknown; message?: unknown };
  const code =
    typeof error.errorCode === 'string' && error.errorCode !== '' ? `${error.errorCode}: ` : '';
  const message = typeof error.message === 'string' && error.message !== '' ? error.message : null;
  return message === null ? statusLine : `${statusLine} ${code}${message}`;
}
