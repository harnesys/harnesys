// biome-ignore-all lint/style/noExcessiveLinesPerFile: agent change and agents_get coverage in one spec
import { describe, expect, test } from 'bun:test';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { AgentGrant } from '../../domain/agent-administration.ts';
import { AskUserInterrupt } from '../../domain/errors.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AgentCatalogDetails,
  AgentChangeSetCatalogResult,
  AgentsCatalogPort,
} from '../../ports/agents-catalog.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { createAgentChangeTools } from './agent-change-tools.ts';

const CALL_INPUT = { agentId: 'self', changes: { tools: ['read_file'] }, reason: 'need reading' };

const DELTA = {
  added: ['read_file'],
  removed: [],
  directAdded: [],
  permissionsEscalated: [],
  skillsAdded: [],
  budgetExpanded: [],
  sourcesAdded: [],
  sourceLevelsUpgraded: [],
  secretsAdded: [],
  pluginsEnabled: [],
  mcpServersAdded: [],
  modeChanged: false,
};

const DIFF = { tools: { before: [], after: ['read_file'] } };

const GRANTS: AgentGrant[] = [
  {
    name: 'read_file',
    exposure: 'direct',
    gate: 'allow',
    source: 'core',
    state: 'available',
    group: 'files',
  },
  {
    name: 'write_file',
    exposure: 'deferred',
    gate: 'ask',
    source: 'pack',
    state: 'granted-deferred',
    group: 'files',
  },
  {
    name: 'mcp_search',
    exposure: null,
    gate: 'allow',
    source: 'mcp',
    state: 'not-granted',
    group: 'mcp',
  },
  {
    name: 'shell',
    exposure: 'direct',
    gate: 'deny',
    source: 'host',
    state: 'denied(override)',
    group: 'shell',
  },
  {
    name: 'alpha_tool',
    exposure: 'deferred',
    gate: 'ask',
    source: 'pack',
    state: 'available',
    group: 'extra',
  },
];

const DETAILS: AgentCatalogDetails = {
  id: 'self',
  name: 'Self Admin',
  role: 'worker',
  instructions: 'do the work',
  level: 'top',
  parentId: null,
  status: 'active',
  owner: { actorId: 'actor-1', name: 'Owner' },
  budget: null,
  permissions: { 'tool:write_file': 'ask' },
  skills: ['repo'],
  tools: ['read_file'],
  modeId: 'narrow',
  mode: { id: 'narrow', name: 'Narrow', source: 'agent' },
  exposure: { default: 'direct', direct: ['read_file'], deferred: [] },
  modes: [{ id: 'narrow', name: 'Narrow', tools: ['read_file'] }],
  grants: GRANTS,
  verification: { unverifiedTools: [], deadRefs: [] },
  sharedSourcePaths: ['/repo'],
  sourceLevels: { '/repo': 'read' },
};

function depsWith(result: AgentChangeSetCatalogResult, details?: AgentCatalogDetails) {
  const agents: AgentsCatalogPort = {
    list: async () => [],
    get: async () => null,
    create: async () => {
      throw new Error('not used');
    },
    changeSet: async () => result,
    ...(details === undefined ? {} : { getDetails: async () => details }),
  };
  return {
    agents,
    resolveScope: (): CapabilityScope => ({
      orgId: 'org-1',
      agentId: 'self',
      hostId: 'host-1',
      sourceIds: [],
      threadId: 'thread-1',
    }),
  };
}

const ctx = { agentId: 'self', runId: 'run-1', threadId: 'thread-1' } as ToolContext;

function toolOf(
  tools: ReturnType<typeof createAgentChangeTools>,
  name: string,
): ReturnType<typeof createAgentChangeTools>[number] {
  const tool = tools.find((row) => row.name === name);
  if (tool === undefined) {
    throw new Error(`${name} is missing`);
  }
  return tool;
}

function changeTool(result: AgentChangeSetCatalogResult) {
  return toolOf(createAgentChangeTools(depsWith(result)), 'agent_change_set');
}

function detailsTool(): ReturnType<typeof createAgentChangeTools>[number] {
  return toolOf(
    createAgentChangeTools(
      depsWith(
        {
          changeId: 'unused',
          status: 'applied',
          effectiveFrom: 'next-run',
          note: 'unused',
          capabilityDelta: DELTA,
          diff: DIFF,
        },
        DETAILS,
      ),
    ),
    'agents_get',
  );
}

async function getDetails(input: Record<string, unknown> = {}) {
  return (await detailsTool().execute(input, ctx)) as Record<string, unknown>;
}

describe('agent_change_set', () => {
  test('parks the run when the change needs owner approval', async () => {
    const tool = changeTool({
      changeId: 'change-1',
      status: 'pending_approval',
      effectiveFrom: 'after-approval',
      note: 'pending',
      capabilityDelta: DELTA,
      diff: DIFF,
      approvalId: 'approval-1',
      expiresAt: new Date(0).toISOString(),
    });
    let thrown: unknown;
    try {
      await tool.execute(CALL_INPUT, ctx);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AskUserInterrupt);
    const interrupt = thrown as AskUserInterrupt;
    expect(interrupt.source).toBe('agent_change');
    expect(interrupt.interruptId).toBe('change-1');
  });

  test('returns the applied change without parking', async () => {
    const tool = changeTool({
      changeId: 'change-2',
      status: 'applied',
      effectiveFrom: 'next-run',
      note: 'applied',
      capabilityDelta: DELTA,
      diff: DIFF,
    });
    const result = (await tool.execute(CALL_INPUT, ctx)) as {
      status: string;
      effectiveFrom: string;
      note: string;
      capabilityDelta: unknown;
      diff: unknown;
    };
    expect(result.status).toBe('applied');
    expect(result.effectiveFrom).toBe('next-run');
    expect(result.note).toBe('applied');
    expect(result.capabilityDelta).toEqual(DELTA);
    expect(result.diff).toEqual(DIFF);
  });

  test('schema accepts changes.modes with exposure and exposureDefault', () => {
    const tool = changeTool({
      changeId: 'change-3',
      status: 'applied',
      effectiveFrom: 'next-run',
      note: 'applied',
      capabilityDelta: DELTA,
      diff: DIFF,
    });
    const input = {
      agentId: 'self',
      reason: 'add focused mode',
      changes: {
        modes: [
          {
            id: 'focused',
            name: 'Focused',
            description: 'Narrow view',
            instructions: 'Only inspect',
            skills: ['repo'],
            tools: ['read_file'],
            permissions: { 'tool:write_file': 'deny', 'tool:agents_manage': 'ask' },
            exposure: { read_file: 'direct', write_file: 'deferred' },
            exposureDefault: 'deferred',
          },
        ],
        modeId: 'focused',
      },
    };
    const validation = validateToolInput(tool.input, input);
    expect(validation.ok).toBe(true);
    const rejected = validateToolInput(tool.input, {
      ...input,
      changes: { modes: [{ id: 'focused', name: 'Focused', packs: {} }] },
    });
    expect(rejected.ok).toBe(false);
  });

  test('execute forwards changes.modes to the change-set service', async () => {
    let captured: unknown;
    const agents: AgentsCatalogPort = {
      list: async () => [],
      get: async () => null,
      create: async () => {
        throw new Error('not used');
      },
      changeSet: async (_scope, input) => {
        captured = input;
        return {
          changeId: 'change-4',
          status: 'applied',
          effectiveFrom: 'next-run',
          note: 'applied',
          capabilityDelta: DELTA,
          diff: { modesJson: { before: [], after: input.changes.modes } },
        };
      },
    };
    const tool = toolOf(
      createAgentChangeTools({
        agents,
        resolveScope: () => ({
          orgId: 'org-1',
          agentId: 'self',
          hostId: 'host-1',
          sourceIds: [],
          threadId: 'thread-1',
        }),
      }),
      'agent_change_set',
    );
    const modes = [
      {
        id: 'focused',
        name: 'Focused',
        exposure: { read_file: 'direct' as const },
        exposureDefault: 'deferred' as const,
      },
    ];
    await tool.execute({ agentId: 'self', changes: { modes }, reason: 'add mode' }, ctx);
    expect((captured as { changes: { modes: unknown } }).changes.modes).toEqual(modes);
  });

  test('schema accepts the full compact capability payload and rejects unknown fields', async () => {
    const tool = changeTool({
      changeId: 'change-5',
      status: 'applied',
      effectiveFrom: 'next-run',
      note: 'applied',
      capabilityDelta: DELTA,
      diff: DIFF,
    });
    const valid = {
      agentId: 'self',
      reason: 'full capability update',
      changes: {
        tools: ['read_file', 'write_file'],
        exposure: { default: 'deferred', direct: ['read_file'], deferred: ['write_file'] },
        budget: {
          maxSteps: 20,
          maxTokens: 4000,
          deadlineMs: 60000,
          policy: 'ask',
          warnAtSteps: 2,
          closeOnExhaustion: true,
          extendDefaultPct: 25,
        },
        skills: ['repo'],
        permissions: { 'tool:write_file': 'ask', 'tool:shell:write': 'deny' },
        modeId: 'focused',
        modes: [{ id: 'focused', name: 'Focused', tools: ['read_file'] }],
        mcpServers: ['docs'],
        enabledPlugins: { 'addon:demo': true },
        sharedSourcePaths: ['/repo'],
        sourceLevels: { '/repo': 'edit' },
        secretNames: ['DEPLOY_TOKEN'],
      },
    };
    expect(validateToolInput(tool.input, valid).ok).toBe(true);
    expect(
      validateToolInput(tool.input, {
        ...valid,
        changes: { tools: null, budget: null, modeId: null, modes: null },
      }).ok,
    ).toBe(true);
    expect(
      validateToolInput(tool.input, {
        ...valid,
        changes: { ...valid.changes, unknownField: true },
      }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tool.input, {
        ...valid,
        changes: { ...valid.changes, permissions: { 'fs.write': 'allow' } },
      }).ok,
    ).toBe(false);
    const legacy = toolOf(
      createAgentChangeTools({
        agents: {
          list: async () => [],
          get: async () => null,
          create: async () => {
            throw new Error('not used');
          },
          changeSet: async () => {
            throw new Error('not used');
          },
        },
        resolveScope: () => ({
          orgId: 'org-1',
          agentId: 'self',
          hostId: 'host-1',
          sourceIds: [],
          threadId: 'thread-1',
        }),
      }),
      'agent_change_set',
    );
    const rejectedLegacy = await legacy.execute(
      { agentId: 'self', changes: { permissions: { 'fs.write': 'allow' } }, reason: 'legacy' },
      ctx,
    );
    expect(rejectedLegacy).toEqual({
      error:
        'changes.permissions.fs.write must be a tool permission key (tool:<toolName> or tool:<toolName>:<action>)',
    });
    expect(
      validateToolInput(tool.input, {
        ...valid,
        changes: { budget: { maxSteps: 10, unexpected: 1 } },
      }).ok,
    ).toBe(false);
  });

  test('returns explicit errors for invalid changes and reason without calling the service', async () => {
    let calls = 0;
    const tool = toolOf(
      createAgentChangeTools({
        agents: {
          list: async () => [],
          get: async () => null,
          create: async () => {
            throw new Error('not used');
          },
          changeSet: async () => {
            calls += 1;
            throw new Error('not used');
          },
        },
        resolveScope: () => ({
          orgId: 'org-1',
          agentId: 'self',
          hostId: 'host-1',
          sourceIds: [],
          threadId: 'thread-1',
        }),
      }),
      'agent_change_set',
    );
    const empty = (await tool.execute({ agentId: 'self', changes: {}, reason: 'empty' }, ctx)) as {
      error: string;
    };
    expect(empty.error).toContain('changes requires at least one change');
    const legacySource = (await tool.execute(
      { agentId: 'self', changes: { sharedSourceIds: ['src-1'] }, reason: 'legacy' },
      ctx,
    )) as { error: string };
    expect(legacySource.error).toContain('pass sharedSourcePaths');
    const relativePath = (await tool.execute(
      { agentId: 'self', changes: { sharedSourcePaths: ['relative/path'] }, reason: 'relative' },
      ctx,
    )) as { error: string };
    expect(relativePath.error).toContain('absolute source roots');
    const relativeLevel = (await tool.execute(
      { agentId: 'self', changes: { sourceLevels: { relative: 'read' } }, reason: 'relative' },
      ctx,
    )) as { error: string };
    expect(relativeLevel.error).toContain('read|edit keyed by an absolute source path');
    const badReason = (await tool.execute(
      { agentId: 'self', changes: { tools: ['read_file'] }, reason: '   ' },
      ctx,
    )) as { error: string };
    expect(badReason.error).toContain('reason is required and must be 1..1000 chars');
    expect(calls).toBe(0);
  });

  test('resolves sharedSourcePaths and sourceLevels and renders paths in diff and capabilityDelta', async () => {
    let captured: unknown;
    const tool = toolOf(
      createAgentChangeTools({
        agents: {
          list: async () => [],
          get: async () => null,
          create: async () => {
            throw new Error('not used');
          },
          resolveSourcePaths: async (_scope, paths) =>
            paths.map((path) => ({ path, sourceId: path === '/repo' ? 'src-1' : 'src-2' })),
          sourcePathsByIds: async (_scope, ids) =>
            Object.fromEntries(ids.map((id) => [id, id === 'src-1' ? '/repo' : '/docs'])),
          changeSet: async (_scope, input) => {
            captured = input;
            return {
              changeId: 'change-6',
              status: 'applied',
              effectiveFrom: 'next-run',
              note: 'applied',
              capabilityDelta: {
                ...DELTA,
                sourcesAdded: ['src-1'],
                sourceLevelsUpgraded: ['src-1'],
              },
              diff: {
                sharedSourceIds: { before: [], after: ['src-1'] },
                sourceLevels: { before: {}, after: { 'src-1': 'edit' } },
              },
            };
          },
        },
        resolveScope: () => ({
          orgId: 'org-1',
          agentId: 'self',
          hostId: 'host-1',
          sourceIds: ['src-1', 'src-2'],
          threadId: 'thread-1',
        }),
      }),
      'agent_change_set',
    );
    const result = (await tool.execute(
      {
        agentId: 'self',
        changes: {
          sharedSourcePaths: ['/repo'],
          sourceLevels: { '/repo': 'edit' },
          secretNames: ['DEPLOY_TOKEN'],
        },
        reason: 'grant repo editing',
      },
      ctx,
    )) as {
      capabilityDelta: { sourcesAdded: string[]; sourceLevelsUpgraded: string[] };
      diff: Record<string, { before: unknown; after: unknown }>;
    };
    expect(captured).toMatchObject({
      agentId: 'self',
      reason: 'grant repo editing',
      changes: {
        sharedSourceIds: ['src-1'],
        sourceLevels: { 'src-1': 'edit' },
        secretNames: ['DEPLOY_TOKEN'],
      },
    });
    expect(result.capabilityDelta.sourcesAdded).toEqual(['/repo']);
    expect(result.capabilityDelta.sourceLevelsUpgraded).toEqual(['/repo']);
    expect(result.diff.sharedSourcePaths).toEqual({ before: [], after: ['/repo'] });
    expect(result.diff.sourceLevels).toEqual({ before: {}, after: { '/repo': 'edit' } });
  });

  test('surfaces self-administration disabled without parking', async () => {
    const tool = toolOf(
      createAgentChangeTools({
        agents: {
          list: async () => [],
          get: async () => null,
          create: async () => {
            throw new Error('not used');
          },
          changeSet: async () => {
            throw new Error(
              'self-administration is disabled for this agent; enable it in the agent settings to change its own capabilities through agent_change_set',
            );
          },
        },
        resolveScope: () => ({
          orgId: 'org-1',
          agentId: 'self',
          hostId: 'host-1',
          sourceIds: [],
          threadId: 'thread-1',
        }),
      }),
      'agent_change_set',
    );
    const result = (await tool.execute(CALL_INPUT, ctx)) as { error: string };
    expect(result.error).toContain('self-administration is disabled');
  });
});

describe('agents_get', () => {
  test('without parameters returns the full compatible details object', async () => {
    const result = await getDetails();
    expect(result as unknown).toEqual(DETAILS);
    expect('grantsTotal' in result).toBe(false);
    expect(Array.isArray(result.grants)).toBe(true);
    expect(result.grants).toHaveLength(GRANTS.length);
    expect(result.grants).toEqual(GRANTS);
  });

  test('sections returns only the selected fields', async () => {
    const identity = await getDetails({ sections: ['identity'] });
    expect(Object.keys(identity).sort()).toEqual(
      ['id', 'level', 'name', 'owner', 'parentId', 'role', 'status'].sort(),
    );
    expect(identity.id).toBe('self');

    const selected = await getDetails({ sections: ['instructions', 'modes', 'verification'] });
    expect(selected).toEqual({
      instructions: DETAILS.instructions,
      modeId: DETAILS.modeId,
      mode: DETAILS.mode,
      verification: DETAILS.verification,
    });
    expect('grants' in selected).toBe(false);

    const sources = await getDetails({ sections: ['sources'] });
    expect(sources).toEqual({
      sharedSourcePaths: DETAILS.sharedSourcePaths,
      sourceLevels: DETAILS.sourceLevels,
    });
  });

  test('sections including grants applies pagination metadata', async () => {
    const result = await getDetails({ sections: ['grants'] });
    expect(Object.keys(result).sort()).toEqual(
      ['grants', 'grantsCount', 'grantsLimit', 'grantsOffset', 'grantsTotal'].sort(),
    );
    expect(result.grantsTotal).toBe(5);
    expect(result.grantsCount).toBe(5);
    expect(result.grantsOffset).toBe(0);
    expect(result.grantsLimit).toBe(100);
    expect((result.grants as AgentGrant[]).map((grant) => grant.name)).toEqual([
      'alpha_tool',
      'mcp_search',
      'read_file',
      'shell',
      'write_file',
    ]);
  });

  test('filters grants by query, state, exposure, source and group', async () => {
    const query = await getDetails({ sections: ['grants'], grantsQuery: 'READ' });
    expect((query.grants as AgentGrant[]).map((g) => g.name)).toEqual(['read_file']);

    const state = await getDetails({ sections: ['grants'], grantsState: 'available' });
    expect((state.grants as AgentGrant[]).map((g) => g.name)).toEqual(['alpha_tool', 'read_file']);

    const direct = await getDetails({ sections: ['grants'], grantsExposure: 'direct' });
    expect((direct.grants as AgentGrant[]).map((g) => g.name)).toEqual(['read_file', 'shell']);

    const deferred = await getDetails({ sections: ['grants'], grantsExposure: 'deferred' });
    expect((deferred.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'alpha_tool',
      'write_file',
    ]);

    const none = await getDetails({ sections: ['grants'], grantsExposure: 'none' });
    expect((none.grants as AgentGrant[]).map((g) => g.name)).toEqual(['mcp_search']);

    const source = await getDetails({ sections: ['grants'], grantsSource: 'pack' });
    expect((source.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'alpha_tool',
      'write_file',
    ]);

    const group = await getDetails({ sections: ['grants'], grantsGroup: 'file' });
    expect(group.grantsTotal).toBe(0);
    const exactGroup = await getDetails({ sections: ['grants'], grantsGroup: 'files' });
    expect((exactGroup.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'read_file',
      'write_file',
    ]);
  });

  test('sorts grants by each supported key', async () => {
    const byState = await getDetails({ sections: ['grants'], grantsSort: 'state' });
    expect((byState.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'alpha_tool',
      'read_file',
      'shell',
      'write_file',
      'mcp_search',
    ]);

    const bySource = await getDetails({ sections: ['grants'], grantsSort: 'source' });
    expect((bySource.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'read_file',
      'shell',
      'mcp_search',
      'alpha_tool',
      'write_file',
    ]);

    const byExposure = await getDetails({ sections: ['grants'], grantsSort: 'exposure' });
    expect((byExposure.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'read_file',
      'shell',
      'alpha_tool',
      'write_file',
      'mcp_search',
    ]);

    const byGate = await getDetails({ sections: ['grants'], grantsSort: 'gate' });
    expect((byGate.grants as AgentGrant[]).map((g) => g.name)).toEqual([
      'mcp_search',
      'read_file',
      'alpha_tool',
      'write_file',
      'shell',
    ]);
  });

  test('paginates grants with limit, offset and nextOffset', async () => {
    const first = await getDetails({
      sections: ['grants'],
      grantsSort: 'name',
      grantsLimit: 2,
    });
    expect((first.grants as AgentGrant[]).map((g) => g.name)).toEqual(['alpha_tool', 'mcp_search']);
    expect(first.grantsTotal).toBe(5);
    expect(first.grantsCount).toBe(2);
    expect(first.grantsOffset).toBe(0);
    expect(first.grantsLimit).toBe(2);
    expect(first.grantsNextOffset).toBe(2);

    const second = await getDetails({
      sections: ['grants'],
      grantsSort: 'name',
      grantsLimit: 2,
      grantsOffset: 2,
    });
    expect((second.grants as AgentGrant[]).map((g) => g.name)).toEqual(['read_file', 'shell']);
    expect(second.grantsNextOffset).toBe(4);

    const last = await getDetails({
      sections: ['grants'],
      grantsSort: 'name',
      grantsLimit: 2,
      grantsOffset: 4,
    });
    expect((last.grants as AgentGrant[]).map((g) => g.name)).toEqual(['write_file']);
    expect('grantsNextOffset' in last).toBe(false);
  });

  test('adds grants metadata when only grants params are passed without sections', async () => {
    const result = await getDetails({ grantsQuery: 'file', grantsLimit: 1 });
    expect(result.name).toBe('Self Admin');
    expect(result.grantsTotal).toBe(2);
    expect(result.grantsCount).toBe(1);
    expect(result.grantsNextOffset).toBe(1);
    expect((result.grants as AgentGrant[])[0]?.name).toBe('read_file');
  });

  test('rejects invalid sections and grants parameters', async () => {
    const badSection = await getDetails({ sections: ['unknown'] });
    expect(badSection.error).toContain('invalid sections value');
    const badState = await getDetails({ grantsState: 'bogus' });
    expect(badState.error).toContain('invalid grantsState');
    const badExposure = await getDetails({ grantsExposure: 'bogus' });
    expect(badExposure.error).toContain('invalid grantsExposure');
    const badSource = await getDetails({ grantsSource: 'bogus' });
    expect(badSource.error).toContain('invalid grantsSource');
    const badSort = await getDetails({ grantsSort: 'bogus' });
    expect(badSort.error).toContain('invalid grantsSort');
    const badLimit = await getDetails({ grantsLimit: 0 });
    expect(badLimit.error).toContain('grantsLimit must be an integer 1..500');
    const bigLimit = await getDetails({ grantsLimit: 501 });
    expect(bigLimit.error).toContain('grantsLimit must be an integer 1..500');
    const badOffset = await getDetails({ grantsOffset: -1 });
    expect(badOffset.error).toContain('grantsOffset must be an integer 0 or greater');
  });
});
