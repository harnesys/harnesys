import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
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
