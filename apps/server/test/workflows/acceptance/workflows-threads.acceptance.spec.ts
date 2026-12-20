import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import { expectError, freshOrg, jsonRequest, startQaServer } from '../helpers.ts';
import { ThreadRepositoryPort } from '../../../src/app/domain/thread/thread-repository.port.ts';

interface ThreadSummaryShape {
  id: string;
  title: string;
  kind: string;
}

describe('hidden workflow threads acceptance', () => {
  let server: TestServer;
  let ownerAuth: AuthSession;

  beforeAll(async () => {
    server = await startQaServer();
    ownerAuth = await server.login();
  });

  afterAll(async () => {
    await server.close();
  });

  test('public threads API rejects kind=workflow and internal workflow threads never leak', async () => {
    const org = await freshOrg(server, ownerAuth);
    const stub = await server.installStubModelProvider({
      orgId: org.orgId,
      auth: ownerAuth,
      providerName: 'threads-stub',
      modelName: 'threads-model',
    });
    const settings = await jsonRequest(server, `/orgs/${org.orgId}/settings`, {
      method: 'PATCH',
      headers: org.headers,
      body: { defaultModelId: stub.modelId },
    });
    expect(settings.status).toBe(200);
    const agent = await jsonRequest(server, `/orgs/${org.orgId}/agents`, {
      method: 'POST',
      headers: org.headers,
      body: { name: 'QA Chat Agent' },
    });
    expect(agent.status).toBe(201);
    const agentId = (agent.body as { id?: string; agent?: { id: string } }).id ??
      (agent.body as { agent: { id: string } }).agent.id;

    const visible = await jsonRequest(server, `/orgs/${org.orgId}/threads`, {
      method: 'POST',
      headers: org.headers,
      body: { agentId, title: 'Visible chat thread' },
    });
    expect(visible.status).toBe(201);
    const visibleThread = (visible.body as { id: string }).id;

    // The public create path rejects the service-only workflow kind (Zod enum + use-case guard).
    const rejected = await jsonRequest(server, `/orgs/${org.orgId}/threads`, {
      method: 'POST',
      headers: org.headers,
      body: { kind: 'workflow', title: 'Hidden workflow thread XYZ' },
    });
    expectError(rejected, 400, 'VALIDATION_ERROR');
    expect(rejected.text).toContain('kind');

    // Workflow agent-step runners create hidden threads through the repository directly.
    const threads = await server.app.container.resolve<ThreadRepositoryPort>(ThreadRepositoryPort);
    const now = new Date().toISOString();
    const hiddenThreadId = crypto.randomUUID();
    await threads.insert({
      id: hiddenThreadId,
      orgId: org.orgId,
      title: 'Hidden workflow thread XYZ',
      kind: 'workflow',
      visibility: 'org',
      dmKey: null,
      autoReplyAgentId: null,
      policy: { version: 1 },
      lastThreadSeq: 0,
      conversationCount: 0,
      parentThreadId: null,
      forkAt: null,
      inheritedEventCount: 0,
      metadata: {},
      runProfileId: null,
      workspaceRef: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    // Sanity check: the hidden row exists in storage, visible only through the repository.
    const stored = await threads.findById(org.orgId, hiddenThreadId);
    expect(stored?.kind).toBe('workflow');

    for (const suffix of ['', '?includeArchived=true']) {
      const listed = await jsonRequest(server, `/orgs/${org.orgId}/threads${suffix}`, {
        headers: org.headers,
      });
      expect(listed.status).toBe(200);
      const items = (listed.body as { items: ThreadSummaryShape[] }).items;
      const ids = items.map((item) => item.id);
      expect(ids).toContain(visibleThread);
      expect(ids).not.toContain(hiddenThreadId);
      expect(items.some((item) => item.title === 'Hidden workflow thread XYZ')).toBe(false);
      expect(items.some((item) => item.kind === 'workflow')).toBe(false);
    }

    const inbox = await jsonRequest(server, `/orgs/${org.orgId}/inbox`, {
      headers: org.headers,
    });
    expect(inbox.status).toBe(200);
    expect(JSON.stringify(inbox.body)).not.toContain('Hidden workflow thread XYZ');
    expect(JSON.stringify(inbox.body)).not.toContain(hiddenThreadId);

    // Direct event reads on hidden threads behave as not-found (no existence leak).
    const hiddenEvent = await jsonRequest(
      server,
      `/orgs/${org.orgId}/threads/${hiddenThreadId}/events/1`,
      { headers: org.headers },
    );
    expect(hiddenEvent.status).toBe(404);
  });
});
