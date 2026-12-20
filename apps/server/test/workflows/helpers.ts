import type {
  AuthSession,
  TestServer,
} from '../harness/index.ts';
import { orgHeaders, startTestServer } from '../harness/index.ts';
import { unbindOrgTransactions } from '../../src/app/domain/persistence/transaction-context.ts';

export const AGENT_ID = '11111111-1111-4111-8111-111111111111';
export const AGENT_ID_2 = '22222222-2222-4222-8222-222222222222';
export const SUBFLOW_ID = '55555555-5555-4555-8555-555555555555';

/**
 * The server harness binds the process-wide OrgTransactionPort and does not unbind it
 * on close, so a second startTestServer in the same bun test process throws
 * TransactionPortReboundException. Reset the binding around each QA server until the
 * DB harness unbinds it itself.
 */
export async function startQaServer(
  options?: Parameters<typeof startTestServer>[0],
): Promise<TestServer> {
  unbindOrgTransactions();
  const server = await startTestServer(options);
  const originalClose = server.close.bind(server);
  server.close = async () => {
    try {
      await originalClose();
    } finally {
      unbindOrgTransactions();
    }
  };
  return server;
}

export interface JsonResult<T = unknown> {
  status: number;
  body: T;
  text: string;
  headers: Headers;
}

export interface ErrorBody {
  statusCode: number;
  errorCode: string;
  message: string;
  path?: string;
  details?: Record<string, unknown>;
}

export async function jsonRequest(
  server: TestServer,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<JsonResult> {
  const hasBody = options.body !== undefined;
  const headers: Record<string, string> = {
    ...(hasBody ? { 'content-type': 'application/json' } : {}),
    ...(options.headers ?? {}),
  };
  const response = await server.request(path, {
    ...(options.method === undefined ? {} : { method: options.method }),
    headers,
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  let body: unknown = undefined;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body: body as never, text, headers: response.headers };
}

export async function freshOrg(
  server: TestServer,
  auth: AuthSession,
  name = `Workflow QA ${crypto.randomUUID().slice(0, 8)}`,
): Promise<{ orgId: string; headers: Record<string, string> }> {
  const org = await server.createOrg(auth, name);
  return { orgId: org.orgId, headers: orgHeaders(auth, org.orgId) };
}

export function minimalSpec(name = 'Minimal QA'): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {},
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'end', type: 'end' },
      ],
      edges: [{ id: 'start-end', from: 'start', fromHandle: 'out', to: 'end' }],
    },
  };
}

export function inputSpec(name = 'Inputs QA'): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        count: { type: 'integer' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    outputs: {
      type: 'object',
      properties: { echo: { type: 'string' } },
      required: ['echo'],
      additionalProperties: false,
    },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'end', type: 'end', output: { echo: '{{ inputs.name }}' } },
      ],
      edges: [{ id: 'start-end', from: 'start', fromHandle: 'out', to: 'end' }],
    },
  };
}

export function agentSpec(
  name = 'Agent QA',
  agentId = AGENT_ID,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {
      type: 'object',
      properties: { topic: { type: 'string' } },
      required: ['topic'],
      additionalProperties: false,
    },
    outputs: {},
    phases: [{ id: 'discover', title: 'Discover' }],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'ask',
          type: 'agent',
          phase: 'discover',
          agentId,
          prompt: 'Investigate {{ inputs.topic }}',
          ...extra,
        },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
        { id: 'e2', from: 'ask', fromHandle: 'out', to: 'end' },
      ],
    },
  };
}

export function capabilitiesSpec(name = 'Capabilities QA'): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: { type: 'object' },
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'ask',
          type: 'agent',
          agentId: AGENT_ID,
          prompt: 'Work',
          tools: ['read_file', 'shell'],
          workspace: { kind: 'worktree', sourceId: 'src-1', worktreeId: 'wt-1' },
        },
        {
          id: 'check',
          type: 'script',
          command: 'echo',
          shell: 'bash',
          timeoutS: 30,
          workspace: { kind: 'folder', path: '/tmp/work' },
        },
        {
          id: 'approve',
          type: 'human',
          kind: 'approval',
          title: 'Approve',
          allowAttachments: false,
          onTimeout: 'fail',
        },
        { id: 'card', type: 'issueOp', operation: 'comment', input: { text: 'hi' } },
        { id: 'ping', type: 'notify', title: 'Done', text: 'Workflow done' },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
        { id: 'e2', from: 'ask', fromHandle: 'out', to: 'check' },
        { id: 'e3', from: 'check', fromHandle: 'out', to: 'approve' },
        { id: 'e4', from: 'approve', fromHandle: 'out', to: 'card' },
        { id: 'e5', from: 'card', fromHandle: 'out', to: 'ping' },
        { id: 'e6', from: 'ping', fromHandle: 'out', to: 'end' },
      ],
    },
  };
}

export function transformSpec(
  name = 'Transform QA',
  code = 'return { doubled: inputs.count * 2 };',
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {
      type: 'object',
      properties: { count: { type: 'integer' } },
      required: ['count'],
      additionalProperties: false,
    },
    outputs: {
      type: 'object',
      properties: { doubled: { type: 'integer' } },
      required: ['doubled'],
      additionalProperties: false,
    },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'double',
          type: 'transform',
          code,
          outputSchema: {
            type: 'object',
            properties: { doubled: { type: 'integer' } },
            required: ['doubled'],
            additionalProperties: false,
          },
        },
        { id: 'end', type: 'end', output: { doubled: '{{ steps.double.output.doubled }}' } },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'double' },
        { id: 'e2', from: 'double', fromHandle: 'out', to: 'end' },
      ],
    },
  };
}

export function humanSpec(name = 'Human QA'): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: { type: 'object' },
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'approve',
          type: 'human',
          kind: 'approval',
          title: 'Approve QA change',
          prompt: 'Please confirm',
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

export function foreachSpec(
  name: string,
  options: {
    bodyNode?: Record<string, unknown>;
    maxItems?: number;
    items?: string;
    workspace?: Record<string, unknown>;
  } = {},
): Record<string, unknown> {
  const bodyNode =
    options.bodyNode ?? {
      id: 'work',
      type: 'transform',
      code: 'return { value: item };',
    };
  return {
    schemaVersion: 1,
    meta: { name },
    inputs: {
      type: 'object',
      properties: { items: { type: 'array' } },
      required: ['items'],
      additionalProperties: false,
    },
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'each',
          type: 'foreach',
          items: options.items ?? 'inputs.items',
          maxItems: options.maxItems ?? 4096,
          errorMode: 'fail-fast',
          streaming: false,
          ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
          body: {
            nodes: [
              { id: 'body-start', type: 'start' },
              bodyNode,
              { id: 'body-end', type: 'end' },
            ],
            edges: [
              { id: 'b1', from: 'body-start', fromHandle: 'out', to: bodyNode.id as string },
              { id: 'b2', from: bodyNode.id as string, fromHandle: 'out', to: 'body-end' },
            ],
          },
        },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'each' },
        { id: 'e2', from: 'each', fromHandle: 'done', to: 'end' },
        { id: 'e3', from: 'each', fromHandle: 'empty', to: 'end' },
      ],
    },
  };
}

export function subflowSpec(workflowId = SUBFLOW_ID): Record<string, unknown> {
  return {
    schemaVersion: 1,
    meta: { name: 'Subflow QA' },
    inputs: { type: 'object' },
    outputs: {},
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'call', type: 'subflow', workflowId, inputs: {} },
        { id: 'end', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'call' },
        { id: 'e2', from: 'call', fromHandle: 'out', to: 'end' },
      ],
    },
  };
}

export interface CreatedWorkflow {
  definition: Record<string, unknown> & {
    id: string;
    slug: string;
    activeVersionId: string | null;
    draftVersionId?: string | null;
  };
}

export async function createWorkflow(
  server: TestServer,
  headers: Record<string, string>,
  orgId: string,
  body: { name: string; slug?: string; description?: string; tags?: string[]; spec: unknown },
): Promise<{ definition: Record<string, unknown> & { id: string; slug: string } }> {
  const result = await jsonRequest(server, `/orgs/${orgId}/workflows`, {
    method: 'POST',
    headers,
    body,
  });
  if (result.status !== 201) {
    throw new Error(`create workflow failed (${result.status}): ${result.text}`);
  }
  return result.body as { definition: Record<string, unknown> & { id: string; slug: string } };
}

export async function createPublishedWorkflow(
  server: TestServer,
  headers: Record<string, string>,
  orgId: string,
  body: { name: string; slug?: string; description?: string; tags?: string[]; spec: unknown },
  changeNote = 'QA publish',
): Promise<{
  definition: Record<string, unknown> & {
    id: string;
    slug: string;
    activeVersionId: string | null;
    activeVersion?: Record<string, unknown>;
  };
  version: Record<string, unknown> & { id: string; versionNumber: number; status: string };
}> {
  const created = await createWorkflow(server, headers, orgId, body);
  const published = await jsonRequest(
    server,
    `/orgs/${orgId}/workflows/${created.definition.id}/publish`,
    { method: 'POST', headers, body: { changeNote } },
  );
  if (published.status !== 200) {
    throw new Error(`publish workflow failed (${published.status}): ${published.text}`);
  }
  return published.body as {
    definition: Record<string, unknown> & {
      id: string;
      slug: string;
      activeVersionId: string | null;
      activeVersion?: Record<string, unknown>;
    };
    version: Record<string, unknown> & { id: string; versionNumber: number; status: string };
  };
}

export interface ViewerSession {
  login: string;
  password: string;
  auth: AuthSession;
  headers: Record<string, string>;
  userId: string;
}

export async function createViewerSession(
  server: TestServer,
  ownerAuth: AuthSession,
  orgId: string,
  name = `viewer-${crypto.randomUUID().slice(0, 8)}`,
): Promise<ViewerSession> {
  const password = 'viewer-password-123';
  const invite = await jsonRequest(server, `/orgs/${orgId}/members/invites`, {
    method: 'POST',
    headers: orgHeaders(ownerAuth, orgId),
    body: { capabilities: ['org.read', 'desk.read', 'source.read', 'terminal.open:ro'] },
  });
  if (invite.status !== 201) {
    throw new Error(`invite viewer failed (${invite.status}): ${invite.text}`);
  }
  const { code } = invite.body as { inviteId: string; code: string };
  const accepted = await jsonRequest(server, `/invites/accept`, {
    method: 'POST',
    body: { code, login: name, password },
  });
  if (accepted.status !== 201 && accepted.status !== 200) {
    throw new Error(`accept invite failed (${accepted.status}): ${accepted.text}`);
  }
  const { userId } = accepted.body as { userId: string; orgId: string };
  const auth = await server.login({ login: name, password });
  return {
    login: name,
    password,
    auth,
    headers: orgHeaders(auth, orgId),
    userId,
  };
}

export function expectError(
  result: JsonResult,
  status: number,
  errorCode?: string,
): ErrorBody {
  if (result.status !== status) {
    throw new Error(
      `Expected HTTP ${status}${errorCode === undefined ? '' : ` ${errorCode}`}, got ${result.status}: ${result.text}`,
    );
  }
  const body = result.body as ErrorBody;
  if (errorCode !== undefined && body.errorCode !== errorCode) {
    throw new Error(
      `Expected errorCode ${errorCode}, got ${String(body.errorCode)} (${result.text})`,
    );
  }
  return body;
}

export interface PendingRuntime {
  pending: boolean;
  message: string;
}

/**
 * The runtime definition reader is still a fallback (`UnavailableWorkflowDefinitionReader`)
 * until SR-DEF/SR-RUN adapters are wired in integration. This probe distinguishes a known
 * pending-wiring response from real validation failures so run acceptance tests can skip
 * with an explicit reason and activate immediately after the wiring lands.
 */
export async function probeRuntime(
  server: TestServer,
  ownerAuth: AuthSession,
): Promise<PendingRuntime> {
  const org = await freshOrg(server, ownerAuth, `Runtime probe ${crypto.randomUUID().slice(0, 8)}`);
  const created = await createPublishedWorkflow(server, org.headers, org.orgId, {
    name: 'Runtime probe',
    spec: minimalSpec('Runtime probe'),
  });
  const started = await jsonRequest(server, `/orgs/${org.orgId}/workflow-runs`, {
    method: 'POST',
    headers: org.headers,
    body: { workflowId: created.definition.id, inputs: {}, origin: 'api' },
  });
  if (started.status === 201) {
    const run = (started.body as { run?: { id?: string } }).run;
    if (run?.id !== undefined) {
      await jsonRequest(
        server,
        `/orgs/${org.orgId}/workflow-runs/${run.id}/control`,
        { method: 'POST', headers: org.headers, body: { action: 'stop', reason: 'QA probe cleanup' } },
      );
    }
    return { pending: false, message: 'workflow run API is wired' };
  }
  const body = started.body as Partial<ErrorBody> | undefined;
  const message = typeof body?.message === 'string' ? body.message : started.text;
  if (started.status === 400 && /not wired|is not configured/i.test(message)) {
    return { pending: true, message };
  }
  throw new Error(
    `Runtime probe failed unexpectedly with ${started.status}: ${started.text}`,
  );
}

export async function waitForRunStatus(
  server: TestServer,
  headers: Record<string, string>,
  orgId: string,
  runId: string,
  statuses: readonly string[],
  timeoutMs = 15_000,
): Promise<{
  run: Record<string, unknown> & { id: string; status: string; outputs?: unknown };
  steps: Array<Record<string, unknown>>;
  humanTasks: Array<Record<string, unknown>>;
  amendments: Array<Record<string, unknown>>;
  artifacts: Array<Record<string, unknown>>;
}> {
  const deadline = Date.now() + timeoutMs;
  let last: JsonResult | undefined;
  while (Date.now() < deadline) {
    last = await jsonRequest(server, `/orgs/${orgId}/workflow-runs/${runId}`, { headers });
    if (last.status === 200) {
      const detail = last.body as {
        run: Record<string, unknown> & { id: string; status: string };
      };
      if (statuses.includes(detail.run.status)) {
        return detail as never;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(
    `run ${runId} did not reach ${statuses.join('|')} in ${timeoutMs}ms; last=${last?.status} ${last?.text}`,
  );
}

export interface ParsedSseFrame {
  event: string;
  id?: string;
  data: unknown;
}

export function parseSse(text: string): ParsedSseFrame[] {
  const frames: ParsedSseFrame[] = [];
  for (const block of text.split('\n\n')) {
    const lines = block.split('\n').filter((line) => line.length > 0 && !line.startsWith(':'));
    if (lines.length === 0) {
      continue;
    }
    let event = 'message';
    let id: string | undefined;
    const data: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event: ')) {
        event = line.slice('event: '.length);
      } else if (line.startsWith('id: ')) {
        id = line.slice('id: '.length);
      } else if (line.startsWith('data: ')) {
        data.push(line.slice('data: '.length));
      }
    }
    if (data.length > 0) {
      frames.push({
        event,
        ...(id === undefined ? {} : { id }),
        data: JSON.parse(data.join('\n')),
      });
    }
  }
  return frames;
}

export function expectValidationIssues(
  body: ErrorBody,
): Array<{ path: Array<string | number>; code?: string; message: string; nodeId?: string; action?: string }> {
  const details = body.details as
    | { issues?: Array<{ path?: Array<string | number>; code?: string; message?: string; nodeId?: string; action?: string }> }
    | undefined;
  const issues = details?.issues;
  if (!Array.isArray(issues) || issues.length === 0) {
    throw new Error(`Expected validation issues in error body, got: ${JSON.stringify(body)}`);
  }
  return issues.map((issue) => ({
    path: issue.path ?? [],
    code: issue.code,
    message: issue.message ?? '',
    nodeId: issue.nodeId,
    action: issue.action,
  }));
}
