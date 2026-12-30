import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CreateExecutionProfileUseCase } from '../../application/execution-profile/create-execution-profile.use-case.ts';
import { UpdateExecutionProfileUseCase } from '../../application/execution-profile/update-execution-profile.use-case.ts';
import {
  ExecutionProfileNameTakenException,
  ExecutionProfileNodeNotFoundException,
  ExecutionProfileNotFoundException,
} from '../../domain/execution-profile/execution-profile.error.ts';
import {
  LOCAL_EXECUTION_PROFILE_ID,
  LOCAL_EXECUTION_PROFILE_NAME,
} from '../../domain/execution-profile/execution-profile.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ExecutionProfileAdapter } from './execution-profile.adapter.ts';

const ORG = 'org-profiles';
const OTHER_ORG = 'org-profiles-other';
const NOW = '2026-12-02T00:00:00.000Z';

describe('ExecutionProfileAdapter on SQLite', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-profiles-'));
  const persistence = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(persistence, new RecordingLogger());
  const profiles = new ExecutionProfileAdapter(persistence, transactions);

  async function seedNode(orgId: string, nodeId: string): Promise<void> {
    const session = await persistence.openOrg(orgId);
    session.sqlite
      .query(
        `INSERT INTO nodes (id, name, role, token_hash, last_seen_at, status, enrolled_at)
         VALUES (?, ?, 'worker', NULL, NULL, 'offline', ?)`,
      )
      .run(nodeId, nodeId, NOW);
  }

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('profile CRUD, lookup by normalized name, and nodes', async () => {
    await seedNode(ORG, 'node-1');
    const created = await profiles.insert(ORG, { name: '  Build Box  ' });
    expect(created.name).toBe('Build Box');
    expect(created.nodeIds).toEqual([]);
    expect((await profiles.findById(ORG, created.id))?.name).toBe('Build Box');
    expect((await profiles.findByName(ORG, ' build box '))?.id).toBe(created.id);
    expect((await profiles.list(ORG)).map((row) => row.id)).toContain(created.id);

    const updated = await profiles.update(ORG, created.id, {
      name: 'Container Box',
      isolation: 'container',
      dockerImage: 'node:22',
    });
    expect(updated.name).toBe('Container Box');
    expect(updated.isolation).toBe('container');
    expect(updated.dockerImage).toBe('node:22');

    const withNodes = await profiles.setNodes(ORG, created.id, ['node-1']);
    expect(withNodes.nodeIds).toEqual(['node-1']);
    expect((await profiles.findById(ORG, created.id))?.nodeIds).toEqual(['node-1']);
    await profiles.removeNodeFromAll(ORG, 'node-1');
    expect((await profiles.findById(ORG, created.id))?.nodeIds).toEqual([]);

    await profiles.delete(ORG, created.id);
    expect(await profiles.findById(ORG, created.id)).toBeUndefined();
    await expect(profiles.delete(ORG, created.id)).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
  });

  test('container profiles may use the built-in default image and can clear a custom image', async () => {
    const useCase = new UpdateExecutionProfileUseCase(profiles);
    const created = await profiles.insert(ORG, { name: '  Default Image  ' });
    const container = await useCase.execute({
      orgId: ORG,
      profileId: created.id,
      body: { isolation: 'container' },
    });
    expect(container.isolation).toBe('container');
    expect(container.dockerImage).toBeNull();

    const custom = await useCase.execute({
      orgId: ORG,
      profileId: created.id,
      body: { isolation: 'container', dockerImage: 'node:22' },
    });
    expect(custom.dockerImage).toBe('node:22');

    const renamed = await useCase.execute({
      orgId: ORG,
      profileId: created.id,
      body: { name: 'Renamed Container' },
    });
    expect(renamed.dockerImage).toBe('node:22');

    const cleared = await useCase.execute({
      orgId: ORG,
      profileId: created.id,
      body: { dockerImage: null },
    });
    expect(cleared.isolation).toBe('container');
    expect(cleared.dockerImage).toBeNull();
    await profiles.delete(ORG, created.id);
  });

  test('persists sandbox policy and org default host sandbox mode', async () => {
    expect(await profiles.getDefaultHostSandboxMode(ORG)).toBe('off');
    const created = await profiles.insert(ORG, {
      name: 'Sandboxed',
      sandboxPolicy: { mode: 'os', network: 'deny' },
    });
    expect(created.sandboxPolicy).toEqual({ mode: 'os', network: 'deny' });
    expect((await profiles.findById(ORG, created.id))?.sandboxPolicy).toEqual({
      mode: 'os',
      network: 'deny',
    });

    const updated = await profiles.update(ORG, created.id, {
      sandboxPolicy: { mode: 'os', network: 'allow', allowFallback: true },
    });
    expect(updated.sandboxPolicy).toEqual({
      mode: 'os',
      network: 'allow',
      allowFallback: true,
    });

    await profiles.setDefaultHostSandboxMode(ORG, 'os');
    expect(await profiles.getDefaultHostSandboxMode(ORG)).toBe('os');
    await profiles.setDefaultHostSandboxMode(ORG, 'off');
    expect(await profiles.getDefaultHostSandboxMode(ORG)).toBe('off');
    await profiles.delete(ORG, created.id);
  });

  test('create applies the org default host sandbox mode to new profiles', async () => {
    await profiles.setDefaultHostSandboxMode(ORG, 'os');
    const created = await new CreateExecutionProfileUseCase(profiles).execute({
      orgId: ORG,
      body: { name: 'From Org Default' },
    });
    expect(created.sandboxPolicy).toEqual({ mode: 'os' });
    await profiles.setDefaultHostSandboxMode(ORG, 'off');
    await profiles.delete(ORG, created.id);
  });

  test('duplicate names and unknown nodes are rejected', async () => {
    const first = await profiles.insert(ORG, { name: 'Unique' });
    await expect(profiles.insert(ORG, { name: ' unique ' })).rejects.toBeInstanceOf(
      ExecutionProfileNameTakenException,
    );
    await expect(profiles.setNodes(ORG, first.id, ['missing-node'])).rejects.toBeInstanceOf(
      ExecutionProfileNodeNotFoundException,
    );
    await profiles.delete(ORG, first.id);
  });

  test('default selection and conditional local seed are idempotent under concurrency', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => profiles.ensureLocalDefault(ORG, 'relay-1')),
    );
    expect(results.every((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)).toBe(true);
    expect(await profiles.getDefault(ORG)).toBe(LOCAL_EXECUTION_PROFILE_ID);
    const list = await profiles.list(ORG);
    expect(list.filter((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)).toHaveLength(1);
    expect(list.find((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)?.nodeIds).toEqual(['relay-1']);
    expect(list.find((row) => row.id === LOCAL_EXECUTION_PROFILE_ID)?.name).toBe(
      LOCAL_EXECUTION_PROFILE_NAME,
    );

    const session = await persistence.openOrg(ORG);
    const settings = session.sqlite
      .query('SELECT count(*) AS count FROM org_execution_settings')
      .get() as { count: number };
    expect(settings.count).toBe(1);

    const other = await profiles.insert(ORG, { name: 'Other' });
    await Promise.all([
      profiles.setDefault(ORG, other.id),
      profiles.setDefault(ORG, other.id),
      profiles.setDefault(ORG, other.id),
    ]);
    expect(await profiles.getDefault(ORG)).toBe(other.id);
    const afterDefault = session.sqlite
      .query('SELECT count(*) AS count FROM org_execution_settings')
      .get() as { count: number };
    expect(afterDefault.count).toBe(1);
    await profiles.ensureLocalDefault(ORG, 'relay-1');
    expect(await profiles.getDefault(ORG)).toBe(other.id);
    await expect(profiles.setDefault(ORG, 'missing')).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
    await profiles.delete(ORG, other.id);
  });

  test('countUsage reports default, agents and board rules', async () => {
    const session = await persistence.openOrg(ORG);
    const profile = await profiles.insert(ORG, { name: 'Usage Target' });
    await profiles.setDefault(ORG, profile.id);
    session.sqlite
      .query(
        `INSERT INTO agents (
          id, org_id, name, role, instructions, execution_profile_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', ?, ?, ?)`,
      )
      .run('agent-1', ORG, 'agent', 'operator', profile.id, NOW, NOW);
    session.sqlite
      .query(
        `INSERT INTO agents (
          id, org_id, name, role, instructions, execution_profile_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, '', NULL, ?, ?)`,
      )
      .run('agent-2', ORG, 'agent-2', 'operator', NOW, NOW);
    session.sqlite
      .query(
        `INSERT INTO issue_boards (id, org_id, name, created_at, updated_at)
         VALUES ('board-1', ?, 'Board', ?, ?)`,
      )
      .run(ORG, NOW, NOW);
    session.sqlite
      .query(
        `INSERT INTO board_rules (
          id, org_id, board_id, trigger_type, actions, created_at, updated_at
        ) VALUES (?, ?, 'board-1', 'manual', ?, ?, ?)`,
      )
      .run(
        'rule-1',
        ORG,
        JSON.stringify([
          {
            type: 'assign',
            target: { kind: 'actor', actorId: 'actor-1' },
            executionProfileId: profile.id,
          },
        ]),
        NOW,
        NOW,
      );

    expect(await profiles.countUsage(ORG, profile.id)).toEqual({
      orgDefault: true,
      agents: 1,
      boardRules: 1,
    });
  });

  test('profiles are org scoped', async () => {
    const inOrg = await profiles.insert(ORG, { name: 'Scoped' });
    expect(await profiles.findById(OTHER_ORG, inOrg.id)).toBeUndefined();
    await expect(profiles.update(OTHER_ORG, inOrg.id, { name: 'x' })).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
    await expect(profiles.delete(OTHER_ORG, inOrg.id)).rejects.toBeInstanceOf(
      ExecutionProfileNotFoundException,
    );
    expect(await profiles.findById(ORG, inOrg.id)).toBeDefined();
    await profiles.delete(ORG, inOrg.id);
  });
});
