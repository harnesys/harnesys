import { describe, expect, test } from 'bun:test';
import {
  AGENT_AVATAR_EMOJIS,
  type Agent,
  configuredAgentAvatarEmoji,
  configuredAgentAvatarMode,
  findAgentForAvatar,
  initialsFromName,
  parseAgentAvatarEmoji,
  parseAgentAvatarMode,
  resolvedAgentAvatarMode,
} from './agent';

describe('agent avatar mode', () => {
  test('keeps an explicit mode and infers legacy image/initials', () => {
    expect(
      configuredAgentAvatarMode({ avatar: 'data:image/webp;base64,AAA', avatarMode: 'emoji' }),
    ).toBe('emoji');
    expect(configuredAgentAvatarMode({ avatar: 'data:image/webp;base64,AAA' })).toBe('image');
    expect(configuredAgentAvatarMode({ avatar: null })).toBe('initials');
    expect(
      configuredAgentAvatarMode({ avatar: 'data:image/webp;base64,AAA', avatarMode: 'nope' }),
    ).toBe('image');
  });

  test('falls back to initials when image style has no uploaded picture', () => {
    expect(resolvedAgentAvatarMode({ avatar: null, avatarMode: 'image' })).toBe('initials');
    expect(
      resolvedAgentAvatarMode({ avatar: 'data:image/png;base64,AAA', avatarMode: 'image' }),
    ).toBe('image');
    expect(resolvedAgentAvatarMode({ avatar: null, avatarMode: 'emoji' })).toBe('emoji');
    expect(
      resolvedAgentAvatarMode({ avatar: 'data:image/png;base64,AAA', avatarMode: 'initials' }),
    ).toBe('initials');
  });

  test('parses only supported modes and emoji variants', () => {
    expect(parseAgentAvatarMode('emoji')).toBe('emoji');
    expect(parseAgentAvatarMode('gif')).toBeNull();
    expect(parseAgentAvatarEmoji('bunny')).toBe('bunny');
    expect(parseAgentAvatarEmoji('ghost')).toBe('sleepy');
    expect(parseAgentAvatarEmoji('cat')).toBe('cat');
    expect(parseAgentAvatarEmoji('dragon')).toBeNull();
  });

  test('defaults the live emoji variant to the first supported mascot', () => {
    expect(configuredAgentAvatarEmoji(null)).toBe(AGENT_AVATAR_EMOJIS[0]);
    expect(configuredAgentAvatarEmoji('dragon')).toBe(AGENT_AVATAR_EMOJIS[0]);
    expect(configuredAgentAvatarEmoji('orbit')).toBe('orbit');
    expect(configuredAgentAvatarEmoji('fox')).toBe('bunny');
  });
});

function agent(id: string, name: string, color: string | null = null): Agent {
  return {
    id,
    orgId: 'org-1',
    parentId: null,
    departmentId: null,
    owner: null,
    name,
    primaryModel: null,
    role: 'Operator',
    instructions: '',
    generation: null,
    fallbackModels: [],
    toolOutput: null,
    budget: null,
    budgetUsdDaily: null,
    selfAdministrationEnabled: false,
    memoryPolicy: null,
    compaction: { name: 'compact', spec: {} },
    autoMode: null,
    skills: [],
    mcpServers: [],
    graph: { nodes: {}, edges: [] },
    capabilities: {},
    permissions: null,
    sharedSourceIds: [],
    sourceLevels: {},
    color,
    avatar: null,
    avatarMode: 'emoji',
    avatarEmoji: 'cyclops',
    hooks: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultWorkspaceRef: null,
    executionProfileId: null,
    modes: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    status: 'idle',
    initials: initialsFromName(name),
    lastActiveAt: '2026-01-01T00:00:00.000Z',
    currentTask: '',
  };
}

describe('findAgentForAvatar', () => {
  const coder = agent('agent-1', 'Coder', 'green');
  const lead = agent('agent-2', 'Code Lead', 'purple');

  test('resolves by explicit agentId first', () => {
    expect(findAgentForAvatar([coder, lead], { agentId: 'agent-2', name: 'Coder' })).toBe(lead);
  });

  test('resolves legacy actor refs by unique name or color match', () => {
    expect(findAgentForAvatar([coder, lead], { name: 'Coder' })).toBe(coder);
    expect(findAgentForAvatar([coder, lead], { name: 'Code Lead', color: 'purple' })).toBe(lead);
    expect(findAgentForAvatar([coder, lead], { name: 'Missing' })).toBeUndefined();
  });

  test('disambiguates duplicate names across orgs by color', () => {
    const other = agent('agent-3', 'Coder', 'red');
    expect(findAgentForAvatar([coder, other], { name: 'Coder', color: 'red' })).toBe(other);
  });
});
