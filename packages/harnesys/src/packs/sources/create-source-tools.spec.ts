import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  SourcesAttachFolderInput,
  SourcesAttachGitInput,
  SourcesPort,
  SourcesSummary,
  SourcesUpdateInput,
} from '../../ports/sources.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
import { sourcesCapability } from './index.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const SUMMARY: SourcesSummary = {
  name: 'repo',
  path: '/srv/repo',
  pathKind: 'local',
  pathUnavailable: null,
  kind: 'git',
  host: null,
  connection: null,
  hostUnavailable: false,
  isDefault: true,
  uiVisibility: 'org',
  vcs: 'git',
  defaultBranch: 'main',
};

const CONTEXT = {} as ToolContext;
const GATE_CONTEXT = { cwd: '/' };

type Call =
  | { kind: 'list'; scope: CapabilityScope }
  | { kind: 'attachFolder'; scope: CapabilityScope; input: SourcesAttachFolderInput }
  | { kind: 'attachGit'; scope: CapabilityScope; input: SourcesAttachGitInput }
  | { kind: 'update'; scope: CapabilityScope; input: SourcesUpdateInput };

function makeTool(
  overrides: {
    list?: (scope: CapabilityScope) => Promise<SourcesSummary[]>;
    update?: (scope: CapabilityScope, input: SourcesUpdateInput) => Promise<SourcesSummary>;
  } = {},
): { tool: ToolDefinition; calls: Call[] } {
  const calls: Call[] = [];
  const sources: SourcesPort = {
    list:
      overrides.list ??
      (async (scope) => {
        calls.push({ kind: 'list', scope });
        return [SUMMARY];
      }),
    attachFolder: async (scope, input) => {
      calls.push({ kind: 'attachFolder', scope, input });
      return SUMMARY;
    },
    attachGit: async (scope, input) => {
      calls.push({ kind: 'attachGit', scope, input });
      return SUMMARY;
    },
    update:
      overrides.update ??
      (async (scope, input) => {
        calls.push({ kind: 'update', scope, input });
        return SUMMARY;
      }),
  };
  const created = sourcesCapability.create({
    ports: { sources },
    spec: {},
    scope: SCOPE,
  });
  const tool = created.tools?.find((entry) => entry.name === 'sources');
  if (tool === undefined) {
    throw new Error('tool sources was not created');
  }
  return { tool, calls };
}

describe('sources pack tools', () => {
  test('declares one flat merged tool in the catalog meta', () => {
    expect(sourcesCapability.meta.tools.map((entry) => entry.name)).toEqual(['sources']);
    const { tool } = makeTool();
    expect(tool.name).toBe('sources');
    expect(tool.input.required).toEqual(['action']);
    expect((tool.input.properties?.action as { enum?: string[] } | undefined)?.enum).toEqual([
      'list',
      'attach',
      'attach_git',
      'update',
    ]);
    expect(Object.keys(tool.input.properties ?? {}).sort()).toEqual([
      'absolutePath',
      'action',
      'branch',
      'credRef',
      'destinationPath',
      'host',
      'name',
      'path',
      'uiVisibility',
      'url',
    ]);
    expect(validateToolInput(tool.input, { action: 'list' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'attach', absolutePath: '/srv/new' }).ok).toBe(
      true,
    );
    expect(validateToolInput(tool.input, { action: 'attach_git', url: 'https://git/x' }).ok).toBe(
      true,
    );
    expect(validateToolInput(tool.input, { action: 'update', path: '/srv/repo' }).ok).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
  });

  test('gates permissions and side effects by action', () => {
    const { tool } = makeTool();
    expect(tool.operations).toEqual(['read', 'write']);
    expect(tool.sideEffect).toBe('write');
    expect(tool.operationsFor?.({ action: 'list' })).toEqual(['read']);
    expect(tool.sideEffectFor?.({ action: 'list' })).toBe('read');
    for (const action of ['attach', 'attach_git', 'update']) {
      expect(tool.operationsFor?.({ action })).toEqual(['write']);
      expect(tool.sideEffectFor?.({ action })).toBe('write');
    }
    expect(tool.operationsFor?.({ action: 'bogus' })).toEqual([]);
    expect(tool.sideEffectFor?.({ action: 'bogus' })).toBe('read');
  });

  test('action list returns the sources without a gate', async () => {
    const { tool, calls } = makeTool();
    expect(await tool.gate?.({ action: 'list' }, GATE_CONTEXT)).toBeUndefined();
    expect(await tool.execute({ action: 'list' }, CONTEXT)).toEqual({ sources: [SUMMARY] });
    expect(calls).toEqual([{ kind: 'list', scope: SCOPE }]);
  });

  test('action attach forwards all fields and asks approval for the folder path', async () => {
    const { tool, calls } = makeTool();
    expect(await tool.gate?.({ action: 'attach' }, GATE_CONTEXT)).toBeUndefined();
    expect(await tool.gate?.({ action: 'attach', absolutePath: '/srv/new' }, GATE_CONTEXT)).toEqual(
      {
        decision: 'ask',
        subject: { file: { path: '/srv/new', action: 'edit' } },
      },
    );
    const input = {
      action: 'attach',
      absolutePath: '/srv/new',
      name: 'new',
      host: 'builder',
      uiVisibility: 'host',
    };
    expect(await tool.execute(input, CONTEXT)).toEqual({ source: SUMMARY });
    expect(calls).toEqual([
      {
        kind: 'attachFolder',
        scope: SCOPE,
        input: { absolutePath: '/srv/new', name: 'new', host: 'builder', uiVisibility: 'host' },
      },
    ]);
  });

  test('action attach_git forwards git fields and always asks approval', async () => {
    const { tool, calls } = makeTool();
    expect(await tool.gate?.({ action: 'attach_git' }, GATE_CONTEXT)).toEqual({
      decision: 'ask',
    });
    expect(
      await tool.gate?.({ action: 'attach_git', destinationPath: '/srv/clone' }, GATE_CONTEXT),
    ).toEqual({
      decision: 'ask',
      subject: { file: { path: '/srv/clone', action: 'edit' } },
    });
    const input = {
      action: 'attach_git',
      url: 'https://git.example/repo.git',
      destinationPath: '/srv/clone',
      name: 'repo',
      host: 'builder',
      branch: 'main',
      credRef: 'github',
      uiVisibility: 'org',
    };
    expect(await tool.execute(input, CONTEXT)).toEqual({ source: SUMMARY });
    expect(calls).toEqual([
      {
        kind: 'attachGit',
        scope: SCOPE,
        input: {
          url: 'https://git.example/repo.git',
          destinationPath: '/srv/clone',
          name: 'repo',
          host: 'builder',
          branch: 'main',
          credRef: 'github',
          uiVisibility: 'org',
        },
      },
    ]);
  });

  test('action update forwards fields and does not ask the attach gate', async () => {
    const { tool, calls } = makeTool();
    expect(
      await tool.gate?.({ action: 'update', path: '/srv/repo' }, GATE_CONTEXT),
    ).toBeUndefined();
    const input = {
      action: 'update',
      path: '/srv/repo',
      name: 'renamed',
      uiVisibility: 'host',
    };
    expect(await tool.execute(input, CONTEXT)).toEqual({ source: SUMMARY });
    expect(calls).toEqual([
      {
        kind: 'update',
        scope: SCOPE,
        input: { path: '/srv/repo', name: 'renamed', uiVisibility: 'host' },
      },
    ]);
  });

  test('rejects unknown actions and missing per-action fields with actionable errors', async () => {
    const { tool, calls } = makeTool();
    const unknown = (await tool.execute({ action: 'bogus' }, CONTEXT)) as { error: string };
    expect(unknown.error).toContain('unknown action: "bogus"');
    expect(unknown.error).toContain('list, attach, attach_git, update');
    const attach = (await tool.execute({ action: 'attach' }, CONTEXT)) as { error: string };
    expect(attach.error).toContain('action "attach" requires absolutePath');
    const attachGit = (await tool.execute({ action: 'attach_git' }, CONTEXT)) as { error: string };
    expect(attachGit.error).toContain('action "attach_git" requires url');
    const update = (await tool.execute({ action: 'update' }, CONTEXT)) as { error: string };
    expect(update.error).toContain('action "update" requires path');
    expect(calls).toEqual([]);
  });

  test('passes port errors and source domain errors through the guard', async () => {
    const { tool } = makeTool({
      update: async () => {
        throw new Error('sources action "update" requires name or uiVisibility');
      },
    });
    expect(await tool.execute({ action: 'update', path: '/srv/repo' }, CONTEXT)).toEqual({
      error: 'sources action "update" requires name or uiVisibility',
    });
    const domain = makeTool({
      list: async () => {
        throw Object.assign(new Error('missing'), {
          errorCode: 'SOURCE_PATH_NOT_FOUND',
          details: { path: '/srv/gone' },
        });
      },
    });
    const result = (await domain.tool.execute({ action: 'list' }, CONTEXT)) as { error: string };
    expect(result.error).toContain('No source matches /srv/gone');
    expect(result.error).toContain('sources (action "list")');
  });
});
