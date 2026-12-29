import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { orgHeaders, startTestServer, type TestServer } from './index.ts';

describe('server test harness', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  test('boots the app, exposes health and initializes the owner session', async () => {
    const health = await server.request('/api/health');
    expect(health.status).toBe(200);
    const healthBody = (await health.json()) as {
      status: string;
      storage: { storageMode: string };
    };
    expect(healthBody.status).toBe('ok');
    expect(healthBody.storage.storageMode).toBe('sqlite');

    const auth = await server.login();
    expect(auth.accessToken.length).toBeGreaterThan(0);
    expect(auth.headers.Authorization).toBe(`Bearer ${auth.accessToken}`);

    const me = await server.api<{
      login: string;
      name: string;
      role: string;
      capabilities: string[];
    }>('/session/me', { headers: auth.headers });
    expect(me.login).toBe(server.owner.login);
    expect(me.name).toBe(server.owner.name);

    const org = await server.createOrg(auth, 'Harness Org');
    expect(org.orgId.length).toBeGreaterThan(0);
    expect(org.name).toBe('Harness Org');

    const meInOrg = await server.api<{ capabilities: string[] }>('/session/me', {
      headers: orgHeaders(auth, org.orgId),
    });
    expect(meInOrg.capabilities.length).toBeGreaterThan(0);

    const actor = await server.api<{ id: string; kind: string }>(
      `/orgs/${org.orgId}/actors/me`,
      { headers: orgHeaders(auth, org.orgId) },
    );
    expect(actor.id.length).toBeGreaterThan(0);
    expect(actor.kind).toBe('user');
  });

  test('registers a deterministic stub model provider without external network', async () => {
    const auth = await server.login();
    const org = await server.createOrg(auth, 'Stub Org');
    const installed = await server.installStubModelProvider({
      orgId: org.orgId,
      auth,
      providerName: 'stub-provider',
      modelName: 'stub-model',
      reply: 'deterministic-reply',
    });
    expect(installed.providerId.length).toBeGreaterThan(0);
    expect(installed.modelId.length).toBeGreaterThan(0);

    const response = await fetch(`${installed.stub.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: installed.modelName,
        messages: [{ role: 'user', content: 'hello' }],
        stream: false,
      }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(body.choices[0]?.message.content).toBe('deterministic-reply');
    expect(
      installed.stub.requests.some((request) => request.path === '/v1/chat/completions'),
    ).toBe(true);

    const providers = await server.api<Array<{ id: string; name: string }>>(
      `/orgs/${org.orgId}/providers`,
      { headers: orgHeaders(auth, org.orgId) },
    );
    expect(providers.map((provider) => provider.id)).toContain(installed.providerId);

    const detail = await server.api<{
      models: Array<{ id: string; contextWindow?: number }>;
    }>(`/orgs/${org.orgId}/providers/${installed.providerId}`, {
      headers: orgHeaders(auth, org.orgId),
    });
    const installedModel = detail.models.find((model) => model.id === installed.modelId);
    expect(installedModel?.contextWindow).toBe(128000);
  });

  test('runs MCP tools in the thread workspace directory', async () => {
    const auth = await server.login();
    const org = await server.createOrg(auth, 'MCP Workspace Org');
    const orgH = orgHeaders(auth, org.orgId);
    const stub = await server.installStubModelProvider({
      orgId: org.orgId,
      auth,
      providerName: 'mcp-ws-stub',
      modelName: 'mcp-ws-model',
    });
    const settings = await server.api(`/orgs/${org.orgId}/settings`, {
      method: 'PATCH',
      headers: orgH,
      body: { defaultModelId: stub.modelId },
    });
    expect(settings).toBeDefined();
    const agent = await server.api<{ id: string }>(`/orgs/${org.orgId}/agents`, {
      method: 'POST',
      headers: orgH,
      body: { name: 'MCP Workspace Agent' },
    });
    const thread = await server.api<{ id: string }>(`/orgs/${org.orgId}/threads`, {
      method: 'POST',
      headers: orgH,
      body: { agentId: agent.id, title: 'MCP workspace thread' },
    });
    const workspace = mkdtempSync(join('/tmp', 'harnesys-mcp-ws-'));
    try {
      writeFileSync(join(workspace, 'package.json'), '{"name":"mcp-ws-check"}');
      const binding = await server.request(
        `/orgs/${org.orgId}/threads/${thread.id}/binding`,
        {
          method: 'PATCH',
          headers: orgH,
          body: JSON.stringify({ workspaceRef: { kind: 'folder', path: workspace } }),
        },
      );
      expect(binding.status).toBe(200);
      const issued = await server.api<{ token: string }>(`/orgs/${org.orgId}/mcp-tokens`, {
        method: 'POST',
        headers: orgH,
        body: { agentId: agent.id, threadId: thread.id, label: 'workspace-check' },
      });
      const response = await server.request(`/api/mcp/${org.orgId}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${issued.token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'list_dir', arguments: { path: '.' } },
        }),
      });
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        result?: { content?: Array<{ text?: string }>; isError?: boolean };
      };
      expect(body.result?.isError).toBe(false);
      const payload = JSON.parse(body.result?.content?.[0]?.text ?? '{}') as {
        entries?: Array<{ name: string }>;
      };
      expect(payload.entries?.map((entry) => entry.name)).toContain('package.json');
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 15_000);

  test('seeds bundled system skills into the harness home', async () => {
    const auth = await server.login();
    const org = await server.createOrg(auth, 'Skills Org');
    const listed = await server.api<{
      skills: Array<{ name: string; origin: { kind: string } }>;
    }>(`/orgs/${org.orgId}/skills`, {
      headers: orgHeaders(auth, org.orgId),
    });
    const systemSkills = listed.skills
      .filter((skill) => skill.origin.kind === 'system')
      .map((skill) => skill.name);
    expect(systemSkills).toContain('harnesys-system');
    expect(systemSkills).toContain('workflow-authoring');
  });
});
