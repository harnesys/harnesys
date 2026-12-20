import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthSession, TestServer } from '../../harness/index.ts';

import { freshOrg, jsonRequest, startQaServer } from '../helpers.ts';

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

  test('kind=workflow threads never leak into thread lists, search, or inbox', async () => {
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
    const agentId = (agent.body as { agent?: { id: string }; id?: string }).id ??
      (agent.body as { agent: { id: string } }).agent.id;

    const visible = await jsonRequest(server, `/orgs/${org.orgId}/threads`, {
      method: 'POST',
      headers: org.headers,
      body: { agentId, title: 'Visible chat thread' },
    });
    expect(visible.status).toBe(201);
    const visibleThread = (visible.body as { id: string }).id;

    const hidden = await jsonRequest(server, `/orgs/${org.orgId}/threads`, {
      method: 'POST',
      headers: org.headers,
      body: { kind: 'workflow', title: 'Hidden workflow thread XYZ' },
    });
    expect(hidden.status).toBe(201);
    const hiddenThreadId = (hidden.body as { id: string }).id;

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
  });
});
