import { describe, expect, test } from 'bun:test';
import { createMemoryActorDirectory } from '../../../application/actors/actor-directory.fixture.ts';
import { CreateWorkflowUseCase } from '../../../application/workflows/definitions/create-workflow.use-case.ts';
import { InMemoryWorkflowDefinitionRepository } from '../../../application/workflows/definitions/in-memory-workflow-definition.repository.ts';
import {
  minimalSpec,
  RecordingOrgAudit,
} from '../../../application/workflows/definitions/workflow-test.fixtures.ts';
import { PublishWorkflowUseCase } from '../../../application/workflows/versions/publish-workflow.use-case.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { CoreWorkflowSpecValidator } from './core-workflow-spec.validator.ts';
import { WorkflowActorAdapter } from './workflow-actor.adapter.ts';

const ORG_ID = 'org-fresh';
const USER_ID = 'user-1';
const PRINCIPAL: UserPrincipal = {
  kind: 'user',
  userId: USER_ID,
  orgId: ORG_ID,
  capabilities: ['desk.read', 'desk.write'],
  isHostAdmin: false,
};

function createHarness() {
  const actors = createMemoryActorDirectory();
  actors.memberships.items = [
    {
      userId: USER_ID,
      orgId: ORG_ID,
      capabilities: ['desk.read', 'desk.write'],
      updatedAt: '2026-12-03T00:00:00.000Z',
    },
  ];
  actors.users.items.set(USER_ID, {
    id: USER_ID,
    login: 'anna',
    name: 'Anna',
    avatar: null,
    color: null,
    passwordHash: 'hash',
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    isHostAdmin: false,
  });
  const adapter = new WorkflowActorAdapter(actors.directory, actors.actors);
  return { actors, adapter };
}

describe('WorkflowActorAdapter', () => {
  test('materializes the acting user actor once on a fresh org', async () => {
    const { actors, adapter } = createHarness();
    expect([...actors.actors.rows.values()].filter((actor) => actor.kind === 'user')).toHaveLength(
      0,
    );

    const first = await adapter.resolveUserActorRef(ORG_ID, USER_ID);
    expect(first).toMatchObject({ kind: 'user', displayName: 'Anna', status: 'active' });

    const second = await adapter.resolveUserActorRef(ORG_ID, USER_ID);
    expect(second?.id).toBe(first?.id);
    expect([...actors.actors.rows.values()].filter((actor) => actor.kind === 'user')).toHaveLength(
      1,
    );
  });

  test('create and publish attribute the acting user on a fresh org', async () => {
    const { actors, adapter } = createHarness();
    const repository = new InMemoryWorkflowDefinitionRepository();
    const validator = new CoreWorkflowSpecValidator();
    const audit = new RecordingOrgAudit();
    const create = new CreateWorkflowUseCase(repository, validator, adapter, audit);
    const publish = new PublishWorkflowUseCase(repository, validator, adapter, audit);

    const created = await create.execute({
      orgId: ORG_ID,
      principal: PRINCIPAL,
      body: { name: 'Fresh org', spec: minimalSpec('Fresh org') },
    });
    const actorRef = await adapter.resolveUserActorRef(ORG_ID, USER_ID);
    expect(actorRef).not.toBeNull();
    expect(created.createdBy?.id).toBe(actorRef?.id);
    expect(created.draft?.publishedBy).toBeNull();

    const published = await publish.execute({
      orgId: ORG_ID,
      workflowId: created.id,
      principal: PRINCIPAL,
      body: {},
    });
    expect(published.version.publishedBy?.id).toBe(actorRef?.id);
    expect([...actors.actors.rows.values()].filter((actor) => actor.kind === 'user')).toHaveLength(
      1,
    );
  });

  test('returns null without creating an actor when the user has no membership', async () => {
    const { actors, adapter } = createHarness();
    expect(await adapter.resolveUserActorRef(ORG_ID, 'stranger')).toBeNull();
    expect(actors.actors.rows.size).toBe(0);
  });

  test('resolves existing actors by id unchanged', async () => {
    const { adapter } = createHarness();
    const ref = await adapter.resolveUserActorRef(ORG_ID, USER_ID);
    expect(await adapter.resolveActorRefById(ORG_ID, ref?.id ?? '')).toEqual(ref);
    expect(await adapter.resolveActorRefById(ORG_ID, 'missing')).toBeNull();
  });
});
