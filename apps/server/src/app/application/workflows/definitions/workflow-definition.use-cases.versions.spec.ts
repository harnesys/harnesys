import { describe, expect, test } from 'bun:test';
import { WorkflowConflict } from '../../../domain/workflow/definition/workflow-definition.error.ts';
import { principal, setup } from './workflow-definition.use-cases.helpers.ts';
import { agentSpec, minimalSpec, TEST_ORG_ID } from './workflow-test.fixtures.ts';

describe('workflow definition publish use-cases', () => {
  test('publish without draft requires a spec and publishes new immutable versions', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: {},
    });
    const eventsBeforeConflict = ctx.events.events.length;
    await expect(
      ctx.publish.execute({
        orgId: TEST_ORG_ID,
        workflowId: created.id,
        principal,
        body: {},
      }),
    ).rejects.toThrow(WorkflowConflict);
    expect(ctx.events.events).toHaveLength(eventsBeforeConflict);

    const rolledBack = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: agentSpec(), changeNote: 'rollback as new version' },
    });
    expect(rolledBack.version.versionNumber).toBe(2);
    expect(ctx.events.events.at(-1)).toMatchObject({
      action: 'published',
      workflowId: created.id,
      versionId: rolledBack.version.id,
    });
    expect(rolledBack.version.changeNote).toBe('rollback as new version');
    const versions = await ctx.listVersions.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
    });
    expect(versions.map((version) => version.versionNumber)).toEqual([2, 1]);
    expect(versions[0]?.status).toBe('published');
    expect(versions[1]?.status).toBe('published');
    expect(versions[1]?.contentHash).not.toBe(versions[0]?.contentHash);
  });

  test('publish can save an updated draft spec before publishing', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec() },
    });
    const published = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: agentSpec(), changeNote: 'with agents' },
    });
    expect(published.version.versionNumber).toBe(1);
    expect(published.version.capabilities.agents).toHaveLength(1);
    expect(published.version.changeNote).toBe('with agents');
  });

  test('publish with replacement spec syncs definition name and keeps prior versions immutable', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec('Audit') },
    });
    const first = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: {},
    });
    const source = minimalSpec('Placeholder');
    const replacement = {
      ...source,
      meta: { ...source.meta, name: '  Publish Rename  ' },
    };
    const published = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: replacement, changeNote: 'rename on publish' },
    });
    expect(published.definition.name).toBe('Publish Rename');
    expect(published.definition.activeVersionId).toBe(published.version.id);
    expect(published.version.spec.meta.name).toBe('Publish Rename');
    expect(published.version.versionNumber).toBe(2);
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'published',
      workflowId: created.id,
      definition: published.definition,
      version: published.version,
      versionId: published.version.id,
    });
    expect(ctx.audit.rows.at(-1)?.action).toBe('workflow_published');
    const firstVersion = await ctx.getVersion.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      versionId: first.version.id,
    });
    expect(firstVersion.spec.meta.name).toBe('Audit');
    expect(firstVersion.contentHash).toBe(first.version.contentHash);
  });
});
