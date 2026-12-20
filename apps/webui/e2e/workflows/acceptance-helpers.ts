import type { E2eApi, E2eState } from '../harness/fixtures.ts';

export function workflowUrl(orgId: string, workflowId: string): string {
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}`;
}

export function workflowRunUrl(orgId: string, workflowId: string, runId: string): string {
  return `/o/${encodeURIComponent(orgId)}/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}`;
}

export function simpleSpec(
  name: string,
  options: { withInput?: boolean } = {},
): Record<string, unknown> {
  const withInput = options.withInput === true;
  return {
    schemaVersion: 1,
    meta: { name, description: 'Workflow QA acceptance', tags: ['qa', 'acceptance'] },
    inputs: withInput
      ? {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        }
      : { type: 'object', properties: {} },
    outputs: withInput
      ? {
          type: 'object',
          properties: { echo: { type: 'string' } },
          required: ['echo'],
          additionalProperties: false,
        }
      : { type: 'object', properties: {} },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        ...(withInput
          ? [{ id: 'end', type: 'end', output: { echo: '{{ inputs.name }}' } }]
          : [{ id: 'end', type: 'end' }]),
      ],
      edges: [
        {
          id: 'start-end',
          from: 'start',
          fromHandle: 'out',
          to: 'end',
        },
      ],
    },
  };
}

export function humanApprovalSpec(name: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name, description: 'Human approval gate', tags: ['qa'] },
    inputs: { type: 'object', properties: {} },
    outputs: { type: 'object', properties: {} },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'approve',
          type: 'human',
          kind: 'approval',
          title: 'Approve QA change',
          prompt: 'Confirm this acceptance run',
          allowAttachments: false,
          onTimeout: 'fail',
        },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'approve' },
        { id: 'e2', from: 'approve', fromHandle: 'out', to: 'end' },
      ],
    },
  };
}

export interface CreatedWorkflow {
  definition: {
    id: string;
    slug: string;
    activeVersionId: string | null;
    draft?: { id: string; inputSchema?: Record<string, unknown> } | null;
    activeVersion?: { id: string } | null;
  };
}

export async function createWorkflowViaApi(
  api: E2eApi,
  state: E2eState,
  body: { name: string; slug?: string; spec: Record<string, unknown> },
): Promise<CreatedWorkflow['definition']> {
  const created = await api.request<CreatedWorkflow>(`/orgs/${state.orgId}/workflows`, {
    method: 'POST',
    orgId: state.orgId,
    body,
  });
  return created.definition;
}

export async function publishWorkflowViaApi(
  api: E2eApi,
  state: E2eState,
  workflowId: string,
  changeNote = 'QA acceptance publish',
): Promise<{ versionId: string; versionNumber: number }> {
  const published = await api.request<{
    version: { id: string; versionNumber: number };
  }>(`/orgs/${state.orgId}/workflows/${workflowId}/publish`, {
    method: 'POST',
    orgId: state.orgId,
    body: { changeNote },
  });
  return {
    versionId: published.version.id,
    versionNumber: published.version.versionNumber,
  };
}

export async function createPublishedWorkflowViaApi(
  api: E2eApi,
  state: E2eState,
  body: { name: string; slug?: string; spec: Record<string, unknown> },
): Promise<{ definition: CreatedWorkflow['definition']; versionId: string }> {
  const definition = await createWorkflowViaApi(api, state, body);
  const published = await publishWorkflowViaApi(api, state, definition.id);
  return { definition, versionId: published.versionId };
}

const runtimeProbeCache = new Map<string, Promise<boolean>>();

/**
 * Probes whether the workflow run API is wired to definitions/execution yet.
 * While SR-DEF/SR-RUN adapters are still placeholders the API returns 400 with
 * "is not wired"; tests that depend on runtime execution skip with a clear
 * reason and activate automatically once the wiring lands.
 */
export function detectRuntimeWired(api: E2eApi, state: E2eState): Promise<boolean> {
  const cached = runtimeProbeCache.get(state.orgId);
  if (cached !== undefined) {
    return cached;
  }
  const probe = (async () => {
    const definition = await createWorkflowViaApi(api, state, {
      name: `Runtime probe ${Date.now()}`,
      spec: simpleSpec('Runtime probe'),
    });
    await publishWorkflowViaApi(api, state, definition.id);
    try {
      const started = await api.request<{ run: { id: string } }>(
        `/orgs/${state.orgId}/workflow-runs`,
        {
          method: 'POST',
          orgId: state.orgId,
          body: { workflowId: definition.id, inputs: {}, origin: 'ui' },
        },
      );
      await api
        .request(`/orgs/${state.orgId}/workflow-runs/${started.run.id}/control`, {
          method: 'POST',
          orgId: state.orgId,
          body: { action: 'stop', reason: 'QA probe cleanup' },
        })
        .catch(() => undefined);
      return true;
    } catch (error) {
      if (error instanceof Error && /not wired|is not configured/i.test(error.message)) {
        return false;
      }
      throw error;
    }
  })();
  runtimeProbeCache.set(state.orgId, probe);
  return probe;
}

export async function waitForRunViaApi(
  api: E2eApi,
  state: E2eState,
  runId: string,
  statuses: readonly string[],
  timeoutMs = 20_000,
): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const detail = await api.request<{
        run: Record<string, unknown> & { status: string };
      }>(`/orgs/${state.orgId}/workflow-runs/${runId}`, { orgId: state.orgId });
      if (statuses.includes(detail.run.status)) {
        return detail.run;
      }
      last = String(detail.run.status);
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(
    `run ${runId} did not reach ${statuses.join('|')} in ${timeoutMs}ms (last=${last})`,
  );
}
