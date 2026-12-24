import { describe, expect, test } from 'bun:test';
import type {
  DirectoryChart,
  DirectoryListing,
  DirectoryPort,
  DirectoryTeamCard,
  InboxToolSummary,
} from 'harnesys';
import { InboxToolPort } from 'harnesys';
import { MemoryAgentRegistry } from '../../application/actors/actor-directory.fixture.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import {
  createDirectoryTeamCardNote,
  formatTeamCard,
  myInboxAvailable,
} from './directory-team-card.ts';

function ref(
  id: string,
  kind: 'user' | 'agent',
  displayName: string,
  status: 'active' | 'inactive' | 'departed' = 'active',
) {
  return {
    id,
    kind,
    displayName,
    handle: null,
    status,
    presence: null,
    lastSeenAt: null,
    agentId: kind === 'agent' ? id : null,
  } as const;
}

function listing(): DirectoryListing {
  return {
    actors: [],
    units: [],
    ownerHealth: { activePeople: 0, agentsWithoutOwner: 0, agentsWithUnresolvedOwner: 0 },
    warnings: [],
    truncated: false,
  };
}

function chart(): DirectoryChart {
  return { roots: [], totalUnits: 0, truncated: false };
}

function card(overrides: Partial<DirectoryTeamCard>): DirectoryTeamCard {
  return {
    actor: ref('actor-1', 'agent', 'Reviewer'),
    unit: null,
    teammates: [],
    parent: null,
    owner: null,
    ownerConfigured: false,
    ...overrides,
  };
}

describe('formatTeamCard', () => {
  test('renders the unit card with lead, teammates and parent only', () => {
    const text = formatTeamCard(
      card({
        unit: { id: 'u1', name: 'Platform', lead: ref('u-ann', 'user', 'Anna Petrova') },
        teammates: [
          { actor: ref('u-ivan', 'user', 'Ivan Petrov'), role: 'member' },
          { actor: ref('a-coder', 'agent', 'Coder'), role: 'member' },
          { actor: ref('u-ann', 'user', 'Anna Petrova'), role: 'lead' },
        ],
        parent: { id: 'u2', name: 'Engineering', lead: ref('u-sergey', 'user', 'Sergey Volkov') },
      }),
    );
    expect(text).toBe(
      [
        'You are Reviewer, an agent in unit Platform (lead: Anna Petrova, person).',
        'Owner: no owner configured; ask an org owner to set one.',
        'Teammates: Ivan Petrov (person), Coder (agent), Anna Petrova (person, lead).',
        'Parent: Engineering (lead: Sergey Volkov, person).',
      ].join('\n'),
    );
    expect(text).not.toContain('inbox');
  });

  test('appends the inbox line when the summary is available and omits it otherwise', () => {
    const team = card({
      unit: { id: 'u1', name: 'Platform', lead: ref('u-ann', 'user', 'Anna Petrova') },
    });
    expect(formatTeamCard(team, { unread: 2, assignments: 1, mentions: 1 })).toContain(
      'Open inbox: 2 (1 assignments, 1 mentions).',
    );
    expect(formatTeamCard(team)).not.toContain('Open inbox');
  });

  test('renders independent agent variants instead of an empty block', () => {
    expect(formatTeamCard(card({ owner: ref('u-1', 'user', 'Anna') }))).toBe(
      'You are Reviewer, an independent agent; owner: Anna (person).',
    );
    expect(formatTeamCard(card({}))).toBe(
      'You are Reviewer, an independent agent; no owner configured.',
    );
    expect(formatTeamCard(card({ owner: ref('u-1', 'user', 'Anna', 'departed') }))).toBe(
      'You are Reviewer, an independent agent; owner Anna has departed; ask the unit lead or an org owner to assign work.',
    );
  });

  test('renders unit owner variants', () => {
    const unit = { id: 'u1', name: 'Platform', lead: ref('u-ann', 'user', 'Anna Petrova') };
    expect(formatTeamCard(card({ unit, owner: ref('u-1', 'user', 'Anna') }))).toContain(
      'Owner: Anna (person).',
    );
    expect(formatTeamCard(card({ unit, owner: ref('u-1', 'user', 'Anna', 'departed') }))).toContain(
      'Owner: Anna has departed;',
    );
    expect(formatTeamCard(card({ unit, owner: ref('u-1', 'user', 'Anna', 'inactive') }))).toContain(
      'Owner: Anna is inactive;',
    );
    expect(formatTeamCard(card({ unit, ownerConfigured: true }))).toContain(
      'Owner: configured owner record is missing;',
    );
  });

  test('names a departed unit lead instead of hiding the problem', () => {
    const text = formatTeamCard(
      card({
        unit: {
          id: 'u1',
          name: 'Platform',
          lead: ref('u-ann', 'user', 'Anna Petrova', 'departed'),
        },
      }),
    );
    expect(text).toContain('(lead: Anna Petrova, person, departed');
  });
});

describe('createDirectoryTeamCardNote', () => {
  test('emits one team note from the directory and handles a missing actor', async () => {
    const directory: DirectoryPort = {
      list: async () => listing(),
      getUnit: async () => {
        throw new Error('unused');
      },
      teamCard: async () => null,
      chart: async () => chart(),
    };
    const provider = createDirectoryTeamCardNote({ orgId: 'org-1', directory });
    expect(provider.contextKind).toBe('team');
    const notes = await provider({
      agentId: 'agent-1',
      runId: 'run-1',
      sessionId: 'session-1',
      nodeId: 'start',
      steps: 0,
      state: {},
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.tag).toBe('team');
    expect(notes[0]?.text).toContain('no actor record');
  });

  test('includes the inbox line only when the agent can run my_inbox', async () => {
    const directory: DirectoryPort = {
      list: async () => listing(),
      getUnit: async () => {
        throw new Error('unused');
      },
      teamCard: async () =>
        card({
          unit: { id: 'u1', name: 'Platform', lead: ref('u-ann', 'user', 'Anna Petrova') },
        }),
      chart: async () => chart(),
    };
    const agents = new MemoryAgentRegistry();
    const agent = agentRecord({ packs: { core: {} } });
    agents.items.push(agent);
    const inbox = new FakeInbox({ unread: 1, assignments: 1, mentions: 0 });
    const provider = createDirectoryTeamCardNote({
      orgId: 'org-1',
      directory,
      agents,
      inbox,
      hostId: 'host-1',
    });
    const notes = await provider({
      agentId: 'agent-1',
      runId: 'run-1',
      sessionId: 'session-1',
      nodeId: 'start',
      steps: 0,
      state: {},
    });
    expect(notes[0]?.text).toContain('Open inbox: 1 (1 assignments, 0 mentions).');
    expect(inbox.calls).toBe(1);

    const withoutCore = createDirectoryTeamCardNote({
      orgId: 'org-1',
      directory,
      agents: agentsWith(agentRecord({ packs: { core: false, files: true } })),
      inbox,
      hostId: 'host-1',
    });
    const omitted = await withoutCore({
      agentId: 'agent-1',
      runId: 'run-1',
      sessionId: 'session-1',
      nodeId: 'start',
      steps: 0,
      state: {},
    });
    expect(omitted[0]?.text).not.toContain('Open inbox');
    expect(myInboxAvailable(agentRecord({}))).toBe(true);
    expect(myInboxAvailable(agentRecord({ packs: { core: false, files: true } }))).toBe(false);
  });
});

class FakeInbox extends InboxToolPort {
  calls = 0;

  constructor(private readonly summaryValue: InboxToolSummary) {
    super();
  }

  async list(): Promise<{ items: []; unread: number }> {
    return { items: [], unread: 0 };
  }

  async acknowledge(): Promise<{ acknowledged: number }> {
    return { acknowledged: 0 };
  }

  async summary(): Promise<InboxToolSummary> {
    this.calls += 1;
    return this.summaryValue;
  }
}

function agentsWith(agent: AgentRecord): MemoryAgentRegistry {
  const registry = new MemoryAgentRegistry();
  registry.items.push(agent);
  return registry;
}

function agentRecord(config: Record<string, unknown>): AgentRecord {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Reviewer',
    role: 'reviewer',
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
    config,
    hooks: [],
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
  };
}
