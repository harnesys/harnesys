import { describe, expect, test } from 'bun:test';
import type { AgentModeDefinition, PackAssignment } from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { ToolPackResolverPort } from '../../domain/agent/tool-pack-resolver.port.ts';
import { validateModes } from './agent-change-modes.ts';

class FakeToolPacks extends ToolPackResolverPort {
  calls: string[][] = [];

  override async resolve(
    tools: readonly string[],
    _declarations: Record<string, PackAssignment>,
  ): Promise<Record<string, PackAssignment>> {
    this.calls.push([...tools]);
    const unknown = tools.find((tool) => tool === 'ghost');
    if (unknown !== undefined) {
      throw new Error(`unknown tool "${unknown}"`);
    }
    return {};
  }

  override async blockedTools(): Promise<string[]> {
    return [];
  }
}

function target(): AgentRecord {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Agent',
    role: 'worker',
    instructions: '',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config: { toolsJson: ['read_file', 'shell'] },
    hooks: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function mode(partial: Partial<AgentModeDefinition> = {}): AgentModeDefinition {
  return { id: 'plan', name: 'Plan', tools: ['read_file'], ...partial };
}

describe('validateModes', () => {
  test('keeps tools [] as an explicit empty subset and omits inherited tools', async () => {
    const toolPacks = new FakeToolPacks();
    const result = await validateModes(toolPacks, target(), [
      mode({ id: 'empty', tools: [] }),
      mode({ id: 'inherit', tools: undefined }),
    ]);
    expect(result[0]?.tools).toEqual([]);
    expect(result[1] && 'tools' in result[1]).toBe(false);
    expect(toolPacks.calls).toHaveLength(0);
  });

  test('rejects duplicate ids', async () => {
    await expect(validateModes(new FakeToolPacks(), target(), [mode(), mode()])).rejects.toThrow(
      'duplicate mode id "plan"',
    );
  });

  test('resolves every mode tool once and surfaces unknown names', async () => {
    const toolPacks = new FakeToolPacks();
    await expect(validateModes(toolPacks, target(), [mode({ tools: ['ghost'] })])).rejects.toThrow(
      'unknown tool "ghost"',
    );
    expect(toolPacks.calls).toEqual([['ghost']]);
  });

  test('keeps explicit runtime errors for invalid mode identity, exposure and gates', async () => {
    const toolPacks = new FakeToolPacks();
    await expect(validateModes(toolPacks, target(), [mode({ id: 'Bad Id' })])).rejects.toThrow(
      'lowercase letters, digits, dash or underscore',
    );
    await expect(
      validateModes(toolPacks, target(), [mode({ exposure: { read_file: 'bogus' as never } })]),
    ).rejects.toThrow('must be direct or deferred');
    await expect(
      validateModes(toolPacks, target(), [
        mode({ permissions: { 'tool:write_file': 'maybe' as never } }),
      ]),
    ).rejects.toThrow('must be allow, ask or deny');
  });

  test('accepts tool-level and per-action permissions and rejects legacy op keys', async () => {
    const toolPacks = new FakeToolPacks();
    const result = await validateModes(toolPacks, target(), [
      mode({
        permissions: {
          'tool:read_file': 'allow',
          'tool:shell:read': 'ask',
          'tool:write_file': 'deny',
        },
      }),
    ]);
    expect(result[0]?.permissions).toEqual({
      'tool:read_file': 'allow',
      'tool:shell:read': 'ask',
      'tool:write_file': 'deny',
    });
    for (const key of ['fs.read', 'fs.write', 'process', 'network', 'mcp', 'agents']) {
      await expect(
        validateModes(toolPacks, target(), [mode({ permissions: { [key]: 'allow' } })]),
      ).rejects.toThrow('is not a tool policy key');
    }
    await expect(
      validateModes(toolPacks, target(), [mode({ permissions: { 'tool:write_file': 'allow' } })]),
    ).resolves.toMatchObject([{ permissions: { 'tool:write_file': 'allow' } }]);
  });
});
