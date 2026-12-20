import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import {
  AGENT_ID,
  AGENT_ID_2,
  agentSpec,
  createPublishedWorkflow,
  createWorkflow,
  freshOrg,
  jsonRequest,
  minimalSpec,
  transformSpec,
  startQaServer,
} from '../helpers.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

interface BackendCase {
  label: string;
  storage: { mode: string; databaseUrl: string };
  expectedHealthMode: string;
}

async function runDefinitionsLifecycle(server: TestServer, expectedHealthMode: string): Promise<void> {
  const health = await jsonRequest(server, '/health');
  expect(health.status).toBe(200);
  expect((health.body as { storage: { storageMode: string } }).storage.storageMode).toBe(
    expectedHealthMode,
  );

  const ownerAuth: AuthSession = await server.login();
  const org = await freshOrg(server, ownerAuth);
  const created = await createWorkflow(server, org.headers, org.orgId, {
    name: 'Parity workflow',
    slug: 'parity-workflow',
    tags: ['parity'],
    spec: agentSpec('Parity workflow', AGENT_ID),
  });
  const workflowId = created.definition.id;

  const listed = await jsonRequest(server, `/orgs/${org.orgId}/workflows?tag=parity`, {
    headers: org.headers,
  });
  expect(listed.status).toBe(200);
  expect((listed.body as { items: Array<{ id: string }> }).items.map((item) => item.id)).toEqual([
    workflowId,
  ]);

  const updated = await jsonRequest(server, `/orgs/${org.orgId}/workflows/${workflowId}`, {
    method: 'PATCH',
    headers: org.headers,
    body: { spec: transformSpec('Parity workflow'), description: 'updated draft' },
  });
  expect(updated.status).toBe(200);
  expect(
    (updated.body as { definition: { versionCount: number; draft: { versionNumber: number } } })
      .definition.versionCount,
  ).toBe(1);

  const published = await jsonRequest(
    server,
    `/orgs/${org.orgId}/workflows/${workflowId}/publish`,
    { method: 'POST', headers: org.headers, body: { changeNote: 'parity v1' } },
  );
  expect(published.status).toBe(200);
  const versionId = (published.body as { version: { id: string } }).version.id;

  const fetched = await jsonRequest(
    server,
    `/orgs/${org.orgId}/workflows/${workflowId}/versions/${versionId}`,
    { headers: org.headers },
  );
  expect(fetched.status).toBe(200);
  const version = (fetched.body as {
    version: {
      id: string;
      status: string;
      capabilities: { agents: unknown[]; usesScripts: boolean };
    };
  }).version;
  expect(version.status).toBe('published');
  expect(version.capabilities.agents).toEqual([]);
  expect(version.capabilities.usesScripts).toBe(false);

  const preflight = await jsonRequest(server, `/orgs/${org.orgId}/workflows/preflight`, {
    method: 'POST',
    headers: org.headers,
    body: { workflowId, inputs: { count: 2 } },
  });
  expect(preflight.status).toBe(200);

  const exported = await jsonRequest(server, `/orgs/${org.orgId}/workflows/${workflowId}/export`, {
    headers: org.headers,
  });
  expect(exported.status).toBe(200);
  const imported = await jsonRequest(server, `/orgs/${org.orgId}/workflows/import`, {
    method: 'POST',
    headers: org.headers,
    body: {
      document: exported.body,
      slug: 'parity-copy',
      agentMapping: { [AGENT_ID]: AGENT_ID_2 },
    },
  });
  expect(imported.status).toBe(201);
  expect((imported.body as { definition: { slug: string; activeVersionId: string | null } }).definition.slug).toBe(
    'parity-copy',
  );
  expect(
    (imported.body as { definition: { activeVersionId: string | null } }).definition
      .activeVersionId,
  ).not.toBeNull();

  const templates = await jsonRequest(server, `/orgs/${org.orgId}/workflows/templates`, {
    headers: org.headers,
  });
  expect(templates.status).toBe(200);

  // Duplicate slug conflict uses DB unique constraints/locks.
  const duplicate = await jsonRequest(server, `/orgs/${org.orgId}/workflows`, {
    method: 'POST',
    headers: org.headers,
    body: { name: 'Duplicate', slug: 'parity-workflow', spec: minimalSpec('Duplicate') },
  });
  expect(duplicate.status).toBe(409);

  // A second org remains isolated on the same backend.
  const other = await freshOrg(server, ownerAuth, 'Parity other org');
  const foreignRead = await jsonRequest(
    server,
    `/orgs/${other.orgId}/workflows/${workflowId}`,
    { headers: other.headers },
  );
  expect(foreignRead.status).toBe(404);
}

describe('workflow definitions HTTP acceptance on SQLite', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startQaServer();
  });

  afterAll(async () => {
    await server.close();
  });

  test('lifecycle, publish, export/import and isolation on SQLite', async () => {
    await runDefinitionsLifecycle(server, 'sqlite');
  });
});

describePostgres('workflow definitions HTTP acceptance on Postgres', () => {
  const cases: BackendCase[] = [
    { label: 'postgres', storage: { mode: 'postgres', databaseUrl: DATABASE_URL }, expectedHealthMode: 'postgres' },
  ];

  for (const backend of cases) {
    describe(backend.label, () => {
      let server: TestServer;

      beforeAll(async () => {
        server = await startQaServer({ storage: backend.storage });
      });

      afterAll(async () => {
        await server.close();
      });

      test('lifecycle, publish, export/import and isolation on Postgres', async () => {
        await runDefinitionsLifecycle(server, backend.expectedHealthMode);
      });
    });
  }
});
