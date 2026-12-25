import { afterEach, describe, expect, test } from 'bun:test';
import type { AgentDefinition } from 'harnesys';
import { type BuildShellOpts, build, disposeBaseDir } from './prepare-org-target.fixtures.ts';
import { prepareTarget } from './prepare-org-target.ts';

afterEach(() => {
  disposeBaseDir();
});

function shellSpecOf(agentDef: AgentDefinition | undefined): Record<string, unknown> {
  const shell = agentDef?.packs?.shell;
  const spec =
    typeof shell === 'object' && shell !== null ? (shell as { spec?: unknown }).spec : undefined;
  return spec !== null && typeof spec === 'object' && !Array.isArray(spec)
    ? (spec as Record<string, unknown>)
    : {};
}

describe('prepareTarget runMode permissions', () => {
  test('stricter mode gates win over agent permissions', async () => {
    const { deps, cache } = build('plan');
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.permissions['tool:write_file']).toBe('deny');
    expect(prepared?.permissions['tool:shell']).toBe('deny');
  });

  test('thread without runMode keeps agent permissions', async () => {
    const { deps, cache } = build(undefined);
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.permissions['tool:write_file']).toBe('allow');
    expect(prepared?.permissions['tool:shell']).toBe('allow');
  });

  test('unknown runMode keeps agent permissions', async () => {
    const { deps, cache, modes } = build('missing');
    modes.preset = undefined;
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.permissions['tool:write_file']).toBe('allow');
    expect(prepared?.permissions['tool:shell']).toBe('allow');
  });
});

describe('prepareTarget runMode capability fields', () => {
  test('agent-local mode from modesJson wins, null packs dropped', async () => {
    const { deps, cache } = build('local', {
      agentModes: [
        {
          id: 'local',
          name: 'Local',
          packs: { shell: true, files: null },
          disabledTools: ['web_fetch'],
          exposure: { web_search: 'deferred' },
        },
      ],
    });
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.mode).toEqual({
      id: 'local',
      packs: { shell: true },
      disabledTools: ['web_fetch'],
      exposure: { web_search: 'deferred' },
    });
  });

  test('agent-local mode instructions stay out of the static prompts', async () => {
    const { deps, cache } = build('local', {
      agentModes: [
        {
          id: 'local',
          name: 'Local',
          instructions: 'Plan before acting.',
        },
      ],
    });
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.agentDef.prompts.main?.instructions).toBe('code');
    expect(prepared?.agentDef.modePrompt).toEqual({
      id: 'local',
      name: 'Local',
      instructions: 'Plan before acting.',
    });
  });

  test('falls back to the org preset when no agent-local mode matches', async () => {
    const { deps, cache } = build('plan');
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.mode?.id).toBe('plan');
  });

  test('default runMode builds no capability fields', async () => {
    const { deps, cache } = build('default');
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.mode).toBeUndefined();
  });

  test('unknown runMode and no default fallback builds no capability fields', async () => {
    const { deps, cache, modes } = build('missing');
    modes.preset = undefined;
    const agent = await deps.agents.findById(deps.orgId, 'agent-1');
    if (agent) {
      agent.defaultModeId = null;
    }
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(prepared?.mode).toBeUndefined();
  });
});

describe('prepareTarget runMode shell spec', () => {
  test('preset blocklist merges under an empty agent shell spec', async () => {
    const opts: BuildShellOpts = {
      agentShell: { spec: {} },
      presetShell: { spec: { blocklist: ['evil-tool *'] } },
    };
    const { deps, cache } = build('plan', opts);
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    expect(shellSpecOf(prepared?.agentDef).blocklist).toEqual(['evil-tool *']);
  });

  test('agent entries survive alongside preset entries', async () => {
    const opts: BuildShellOpts = {
      agentShell: { spec: { allowlist: ['git status'], blocklist: ['agent-blocked *'] } },
      presetShell: { spec: { allowlist: ['bun *'], blocklist: ['evil-tool *'] } },
    };
    const { deps, cache } = build('plan', opts);
    const prepared = await prepareTarget(deps, 'thread-1', 'agent-1', cache);
    const spec = shellSpecOf(prepared?.agentDef);
    expect(spec.allowlist).toEqual(['git status', 'bun *']);
    expect(spec.blocklist).toEqual(['evil-tool *', 'agent-blocked *']);
  });
});
