import { describe, expect, test } from 'bun:test';
import { buildWorkflowVersionContent } from '../../../domain/workflow/definition/workflow-definition.ts';
import { principal, setup } from './workflow-definition.use-cases.helpers.ts';
import { minimalSpec, TEST_ORG_ID } from './workflow-test.fixtures.ts';

describe('workflow naming semantics', () => {
  test('create syncs spec.meta.name with the canonical definition name', async () => {
    const ctx = setup();
    const source = minimalSpec('Old name');
    const spec = {
      ...source,
      meta: { ...source.meta, description: 'keep me', icon: 'bolt' },
    };
    const definition = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: ' Audit Files ', spec },
    });
    expect(definition.name).toBe('Audit Files');
    expect(definition.draft?.spec.meta).toEqual({ ...spec.meta, name: 'Audit Files' });
    expect(definition.draft?.spec.meta.description).toBe('keep me');
    expect(definition.draft?.spec.meta.icon).toBe('bolt');
    const expected = { ...spec, meta: { ...spec.meta, name: 'Audit Files' } };
    expect(definition.draft?.contentHash).toBe(buildWorkflowVersionContent(expected).contentHash);
    expect(definition.draft?.contentHash).not.toBe(buildWorkflowVersionContent(source).contentHash);
  });

  test('update name syncs the draft spec and leaves published versions immutable', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec('Audit') },
    });
    const draftId = created.draft?.id;
    const renamed = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { name: 'Renamed' },
    });
    expect(renamed.name).toBe('Renamed');
    expect(renamed.draft?.id).toBe(draftId);
    expect(renamed.draft?.spec.meta.name).toBe('Renamed');
    expect(renamed.draft?.contentHash).toBe(
      buildWorkflowVersionContent(minimalSpec('Renamed')).contentHash,
    );
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'updated',
      workflowId: created.id,
      versionId: draftId,
      definition: renamed,
      version: renamed.draft,
    });

    const published = await ctx.publish.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: {},
    });
    const publishedHash = published.version.contentHash;
    const renamedActive = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { name: 'Renamed Active' },
    });
    expect(renamedActive.name).toBe('Renamed Active');
    expect(renamedActive.draft).toBeNull();
    expect(renamedActive.activeVersion?.spec.meta.name).toBe('Renamed');
    expect(renamedActive.activeVersion?.contentHash).toBe(publishedHash);
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'updated',
      workflowId: created.id,
      definition: renamedActive,
    });
    expect(ctx.events.events.at(-1)).not.toHaveProperty('versionId');
  });

  test('update spec derives definition name and body name overrides spec meta name', async () => {
    const ctx = setup();
    const created = await ctx.create.execute({
      orgId: TEST_ORG_ID,
      principal,
      body: { name: 'Audit', spec: minimalSpec('Audit') },
    });
    const fromSpec = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { spec: minimalSpec('Spec Rename') },
    });
    expect(fromSpec.name).toBe('Spec Rename');
    expect(fromSpec.draft?.spec.meta.name).toBe('Spec Rename');
    expect(fromSpec.draft?.contentHash).toBe(
      buildWorkflowVersionContent(minimalSpec('Spec Rename')).contentHash,
    );

    const both = await ctx.update.execute({
      orgId: TEST_ORG_ID,
      workflowId: created.id,
      principal,
      body: { name: 'Body Name', spec: minimalSpec('Ignored Name') },
    });
    expect(both.name).toBe('Body Name');
    expect(both.draft?.spec.meta.name).toBe('Body Name');
    expect(both.draft?.contentHash).toBe(
      buildWorkflowVersionContent(minimalSpec('Body Name')).contentHash,
    );
  });
});
