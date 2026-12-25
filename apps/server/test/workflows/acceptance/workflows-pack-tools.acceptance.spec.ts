import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  type ToolContext,
  workflowsCapability,
} from 'harnesys';
import type { AuthSession, TestServer } from '../../harness/index.ts';
import { freshOrg, humanSpec, jsonRequest, minimalSpec, startQaServer } from '../helpers.ts';
import { workflowToolsDeps } from '../../../src/app/infra/runtime/packs/workflows/org-workflows-pack.holder.ts';
import { OrgWorkflowsPackPort } from '../../../src/app/infra/runtime/packs/workflows/org-workflows.pack.port.ts';
import { HostFsLayoutPort } from '../../../src/app/domain/machine/host-fs-layout.port.ts';
import { SkillsTierCachePort } from '../../../src/app/domain/skills/skills-tier-cache.port.ts';
import { seedSystemSkills } from '../../../src/app/infra/skills/system-skills-seed.ts';
import { bundledAssetsRoot } from '../../../src/const.ts';

const EXPECTED_TOOLS = [
  'workflow_def',
  'workflow_run',
  'workflow_run_admin',
  'workflow_template',
];

describe('S11: workflows pack tools, templates, skill and eval preset acceptance', () => {
  let server: TestServer;
  let ownerAuth: AuthSession;

  beforeAll(async () => {
    server = await startQaServer({ seedSystemSkills: false });
    ownerAuth = await server.login();
  });

  afterAll(async () => {
    await server.close();
  });

  test('workflow_* pack tools are wired through DI holder and execute create/validate/publish/run/status/control', async () => {
    const org = await freshOrg(server, ownerAuth);
    const port = await server.app.container.resolve<OrgWorkflowsPackPort>(OrgWorkflowsPackPort);
    expect(port).toBeInstanceOf(OrgWorkflowsPackPort);
    expect(workflowToolsDeps()).toBe(port);

    const scope = {
      orgId: org.orgId,
      agentId: crypto.randomUUID(),
      sourceIds: [],
      threadId: crypto.randomUUID(),
    };
    const created = workflowsCapability.create({
      ports: { workflows: port },
      spec: {},
      scope,
    });
    const tools = new Map((created.tools ?? []).map((entry) => [entry.name, entry]));
    expect([...tools.keys()].sort()).toEqual([...EXPECTED_TOOLS].sort());
    expect(created.instructions).toContain('workflow-authoring');
    const ctx = {} as ToolContext;

    const list0 = (await tools.get('workflow_def')?.execute({ action: 'list' }, ctx)) as {
      items: Array<{ id: string }>;
    };
    expect(list0.items).toEqual([]);

    const valid = (await tools.get('workflow_def')?.execute(
      { action: 'validate', spec: minimalSpec('Pack S11') },
      ctx,
    )) as { valid: boolean; issues: unknown[] };
    expect(valid.valid).toBe(true);
    expect(valid.issues).toEqual([]);

    const invalid = (await tools.get('workflow_def')?.execute(
      {
        action: 'validate',
        spec: {
          schemaVersion: 1,
          meta: { name: 'Broken' },
          inputs: {},
          outputs: {},
          phases: [],
          graph: { nodes: [{ id: 'a', type: 'start' }, { id: 'b', type: 'start' }], edges: [] },
        },
      },
      ctx,
    )) as { valid: boolean; issues: Array<{ code: string; action?: string }> };
    expect(invalid.valid).toBe(false);
    expect(invalid.issues.some((issue) => issue.code === 'start_count')).toBe(true);

    const createdWorkflow = (await tools.get('workflow_def')?.execute(
      {
        action: 'create',
        name: 'Pack S11 minimal',
        slug: 'pack-s11-minimal',
        spec: minimalSpec('Pack S11 minimal'),
      },
      ctx,
    )) as { definition: { id: string; slug: string; status: string } };
    expect(createdWorkflow.definition.slug).toBe('pack-s11-minimal');
    const workflowId = createdWorkflow.definition.id;

    const listed = (await tools.get('workflow_def')?.execute(
      { action: 'list', query: 'Pack S11' },
      ctx,
    )) as {
      items: Array<{ id: string }>;
    };
    expect(listed.items.map((item) => item.id)).toContain(workflowId);

    const published = (await tools.get('workflow_def')?.execute(
      { action: 'publish', workflowId, changeNote: 'pack publish' },
      ctx,
    )) as { definition: { activeVersionId: string }; version: { id: string; status: string } };
    expect(published.definition.activeVersionId).toBe(published.version.id);
    expect(published.version.status).toBe('published');

    const started = (await tools.get('workflow_run')?.execute(
      { workflowId, inputs: {}, idempotencyKey: 'pack-s11-run-1' },
      ctx,
    )) as { run: { id: string; origin: string; originRef?: { threadId?: string } } };
    expect(started.run.origin).toBe('thread');
    expect(started.run.originRef?.threadId).toBe(scope.threadId);

    // Wait through the pack status tool until terminal.
    let status: { run: { status: string; outputs?: unknown }; steps: unknown[] } | undefined;
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      status = (await tools.get('workflow_run_admin')?.execute(
        { action: 'status', runId: started.run.id },
        ctx,
      )) as {
        run: { status: string; outputs?: unknown };
        steps: unknown[];
      };
      if (status.run.status === 'completed') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(status?.run.status).toBe('completed');

    const events = (await tools.get('workflow_run_admin')?.execute(
      { action: 'events', runId: started.run.id, fromSeq: 0, limit: 200 },
      ctx,
    )) as { runId: string; events: Array<{ type: string; seq: number }>; latestSeq: number };
    expect(events.runId).toBe(started.run.id);
    expect(events.events.some((event) => event.type === 'run.settled')).toBe(true);
    expect(events.latestSeq).toBeGreaterThan(0);

    // Control tools: a human gate pauses the run, then pause/resume/stop through the pack.
    const humanCreated = (await tools.get('workflow_def')?.execute(
      {
        action: 'create',
        name: 'Pack S11 human',
        slug: 'pack-s11-human',
        spec: humanSpec('Pack S11 human'),
      },
      ctx,
    )) as { definition: { id: string } };
    const humanId = humanCreated.definition.id;
    await tools.get('workflow_def')?.execute({ action: 'publish', workflowId: humanId }, ctx);
    const humanRun = (await tools.get('workflow_run')?.execute(
      { workflowId: humanId, inputs: {} },
      ctx,
    )) as { run: { id: string } };
    const humanRunId = humanRun.run.id;
    const humanDeadline = Date.now() + 15_000;
    let humanStatus = '';
    while (Date.now() < humanDeadline) {
      const current = (await tools.get('workflow_run_admin')?.execute(
        { action: 'status', runId: humanRunId },
        ctx,
      )) as {
        run: { status: string };
      };
      humanStatus = current.run.status;
      if (humanStatus === 'waiting') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(humanStatus).toBe('waiting');

    const paused = (await tools.get('workflow_run_admin')?.execute(
      { action: 'pause', runId: humanRunId, reason: 'pack pause' },
      ctx,
    )) as { run: { status: string } };
    expect(paused.run.status).toBe('paused');
    const resumed = (await tools.get('workflow_run_admin')?.execute(
      { action: 'resume', runId: humanRunId, reason: 'pack resume' },
      ctx,
    )) as { run: { status: string } };
    expect(resumed.run.status).toBe('queued');
    const stopped = (await tools.get('workflow_run_admin')?.execute(
      { action: 'stop', runId: humanRunId, reason: 'pack stop' },
      ctx,
    )) as { run: { status: string } };
    expect(stopped.run.status).toBe('cancelled');

    // Invalid pack inputs return structured, actionable tool errors rather than throwing.
    const badControl = (await tools.get('workflow_run_admin')?.execute(
      { action: 'explode', runId: humanRunId },
      ctx,
    )) as { code?: string; error?: string; action?: string };
    expect(badControl.code).toBe('workflow_input_invalid');
    expect(typeof badControl.action).toBe('string');

    const templates = (await tools.get('workflow_template')?.execute(
      { action: 'list' },
      ctx,
    )) as {
      items: Array<{ id: string }>;
    };
    expect(templates.items.map((item) => item.id)).toContain('bundled:audit-and-verify');

    const exported = (await tools.get('workflow_def')?.execute(
      { action: 'export', workflowId },
      ctx,
    )) as {
      format: string;
      definition: { id: string };
    };
    expect(exported.format).toBe('harnesys.workflow');
    expect(exported.definition.id).toBe(workflowId);
  }, 45_000);

  test('workflow-authoring skill and workflows eval preset are shipped and visible through APIs', async () => {
    const org = await freshOrg(server, ownerAuth);

    // The test harness bypasses main.ts startup seeding; exercise the same seed step here.
    const layout = await server.app.container.resolve<HostFsLayoutPort>(HostFsLayoutPort);
    const seeded = seedSystemSkills({
      bundledRoot: bundledAssetsRoot(),
      targetDir: layout.systemSkillsDir(),
      appVersion: 'test',
    });
    expect(seeded.added).toContain('workflow-authoring');
    const tierCache = await server.app.container.resolve<SkillsTierCachePort>(SkillsTierCachePort);
    tierCache.invalidate();

    const skills = await jsonRequest(server, `/orgs/${org.orgId}/skills`, {
      headers: org.headers,
    });
    expect(skills.status).toBe(200);
    const skillItems = (skills.body as { skills: Array<{ name: string }> }).skills;
    expect(skillItems.some((skill) => skill.name === 'workflow-authoring')).toBe(true);

    const presets = await jsonRequest(server, `/orgs/${org.orgId}/evals/suites/presets`, {
      headers: org.headers,
    });
    expect(presets.status).toBe(200);
    const presetItems = (presets.body as { items: Array<{ key?: string; presetKey?: string }> }).items;
    expect(
      presetItems.some((preset) => (preset.key ?? preset.presetKey) === 'workflows'),
    ).toBe(true);

    const templates = await jsonRequest(server, `/orgs/${org.orgId}/workflows/templates`, {
      headers: org.headers,
    });
    expect(templates.status).toBe(200);
    expect(
      (templates.body as { items: Array<{ id: string }> }).items.map((item) => item.id),
    ).toContain('bundled:audit-and-verify');
  });
});
