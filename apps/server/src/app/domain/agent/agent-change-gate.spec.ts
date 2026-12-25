import { describe, expect, test } from 'bun:test';
import type { AgentChangeDiff } from 'harnesys';
import type { AgentCapabilitySnapshot } from './agent-change-gate.ts';
import { capabilityDeltaOf, isExpansion, selfRevertOf } from './agent-change-gate.ts';

const equals = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

function snapshot(overrides: Partial<AgentCapabilitySnapshot>): AgentCapabilitySnapshot {
  return {
    tools: [],
    permissions: {},
    skills: [],
    budget: null,
    sourceIds: [],
    sourceLevels: {},
    secretNames: [],
    mcpServers: [],
    enabledPlugins: {},
    modeId: null,
    mode: null,
    modeProfiles: [],
    exposureDefault: 'direct',
    grants: [],
    deadRefs: [],
    unverifiedTools: [],
    ...overrides,
  };
}

describe('capabilityDeltaOf', () => {
  test('reports tool additions, removals and deferred-to-direct moves', () => {
    const before = snapshot({
      tools: [
        { name: 'a', exposure: 'direct' },
        { name: 'b', exposure: 'deferred' },
        { name: 'gone', exposure: 'direct' },
      ],
    });
    const after = snapshot({
      tools: [
        { name: 'a', exposure: 'deferred' },
        { name: 'b', exposure: 'direct' },
        { name: 'c', exposure: 'direct' },
      ],
    });
    expect(capabilityDeltaOf(before, after)).toEqual({
      added: ['c'],
      removed: ['gone'],
      directAdded: ['b', 'c'],
      permissionsEscalated: [],
      skillsAdded: [],
      budgetExpanded: [],
      sourcesAdded: [],
      sourceLevelsUpgraded: [],
      secretsAdded: [],
      pluginsEnabled: [],
      mcpServersAdded: [],
      modeChanged: false,
    });
  });

  test('escalates explicit tool and action policy relaxations and removals of restrictions', () => {
    const before = snapshot({
      permissions: { 'tool:shell': 'ask', 'tool:write_file': 'deny' },
    });
    const after = snapshot({ permissions: { 'tool:shell': 'allow' } });
    expect(capabilityDeltaOf(before, after).permissionsEscalated).toEqual([
      'tool:shell',
      'tool:write_file',
    ]);
  });

  test('does not escalate adding allow for a default-allow tool or tightening a gate', () => {
    const grant = (name: string, gate: 'allow' | 'ask' | 'deny') => ({
      name,
      exposure: 'direct' as const,
      gate,
      source: 'pack' as const,
      state: 'available' as const,
    });
    const before = snapshot({ permissions: {}, grants: [grant('read_file', 'allow')] });
    const addedAllow = snapshot({
      permissions: { 'tool:read_file': 'allow' },
      grants: [grant('read_file', 'allow')],
    });
    expect(capabilityDeltaOf(before, addedAllow).permissionsEscalated).toEqual([]);
    const addedAsk = snapshot({
      permissions: { 'tool:read_file': 'ask' },
      grants: [grant('read_file', 'allow')],
    });
    expect(capabilityDeltaOf(before, addedAsk).permissionsEscalated).toEqual([]);
    const tightened = snapshot({
      permissions: { 'tool:shell': 'deny' },
      grants: [grant('shell', 'deny')],
    });
    expect(
      capabilityDeltaOf(
        snapshot({ permissions: { 'tool:shell': 'allow' }, grants: [grant('shell', 'allow')] }),
        tightened,
      ).permissionsEscalated,
    ).toEqual([]);
  });

  test('escalates adding explicit allow for a default-ask tool', () => {
    const before = snapshot({
      permissions: {},
      grants: [
        {
          name: 'shell',
          exposure: 'direct',
          gate: 'ask',
          source: 'pack' as const,
          state: 'available',
        },
      ],
    });
    const after = snapshot({
      permissions: { 'tool:shell': 'allow' },
      grants: [
        {
          name: 'shell',
          exposure: 'direct',
          gate: 'allow',
          source: 'pack' as const,
          state: 'available',
        },
      ],
    });
    expect(capabilityDeltaOf(before, after).permissionsEscalated).toEqual(['tool:shell']);
  });

  test('escalates per-action permission keys', () => {
    const before = snapshot({ permissions: { 'tool:terminal:read': 'ask' } });
    const after = snapshot({ permissions: { 'tool:terminal:read': 'allow' } });
    expect(capabilityDeltaOf(before, after).permissionsEscalated).toEqual(['tool:terminal:read']);
  });

  test('ignores legacy operation keys in legacy snapshots', () => {
    const before = snapshot({ permissions: { 'fs.write': 'deny' } });
    const after = snapshot({ permissions: {} });
    expect(capabilityDeltaOf(before, after).permissionsEscalated).toEqual([]);
  });

  test('reports added skills and sources only', () => {
    const before = snapshot({ skills: ['one'], sourceIds: ['s1'] });
    const after = snapshot({ skills: ['one', 'two'], sourceIds: ['s1', 's2'] });
    const delta = capabilityDeltaOf(before, after);
    expect(delta.skillsAdded).toEqual(['two']);
    expect(delta.sourcesAdded).toEqual(['s2']);
  });

  test('reports source level upgrades, secrets, plugins and mcp servers', () => {
    const before = snapshot({
      sourceLevels: {
        'src-up': 'read',
        'src-same': 'edit',
        'src-down': 'edit',
        'src-drop': 'read',
      },
      secretNames: ['kept'],
      enabledPlugins: { kept: true, enabled: false },
      mcpServers: ['github'],
    });
    const after = snapshot({
      sourceLevels: { 'src-up': 'edit', 'src-same': 'edit', 'src-down': 'read' },
      secretNames: ['kept', 'fresh'],
      enabledPlugins: { kept: true, enabled: true },
      mcpServers: ['github', 'linear'],
    });
    const delta = capabilityDeltaOf(before, after);
    expect(delta.sourceLevelsUpgraded).toEqual(['src-drop', 'src-up']);
    expect(delta.secretsAdded).toEqual(['fresh']);
    expect(delta.pluginsEnabled).toEqual(['enabled']);
    expect(delta.mcpServersAdded).toEqual(['linear']);
  });

  test('reports a mode binding as a mode change', () => {
    const before = snapshot({ modeId: null });
    const after = snapshot({ modeId: 'review' });
    expect(capabilityDeltaOf(before, after).modeChanged).toBe(true);
  });

  test('budget expansion covers limit increases, removals, policy and extension', () => {
    const before = snapshot({
      budget: { maxSteps: 10, maxTokens: 100, policy: 'ask', extendDefaultPct: 0 },
    });
    const after = snapshot({
      budget: { maxSteps: 20, policy: 'error', extendDefaultPct: 5 },
    });
    expect(capabilityDeltaOf(before, after).budgetExpanded).toEqual([
      'maxSteps',
      'maxTokens',
      'policy',
      'extendDefaultPct',
    ]);
  });

  test('budget narrowing is not expansion', () => {
    const before = snapshot({
      budget: { maxSteps: 20, policy: 'error', extendDefaultPct: 5 },
    });
    const after = snapshot({ budget: { maxSteps: 10, policy: 'ask', extendDefaultPct: 0 } });
    expect(capabilityDeltaOf(before, after).budgetExpanded).toEqual([]);
    expect(isExpansion(capabilityDeltaOf(before, after))).toBe(false);
  });
});

describe('isExpansion', () => {
  test('false for an empty delta', () => {
    expect(isExpansion(capabilityDeltaOf(snapshot({}), snapshot({})))).toBe(false);
  });

  test('true when any capability is added or escalated', () => {
    const delta = capabilityDeltaOf(
      snapshot({ permissions: { 'tool:shell': 'ask' } }),
      snapshot({ permissions: { 'tool:shell': 'allow' } }),
    );
    expect(delta.permissionsEscalated).toEqual(['tool:shell']);
    expect(isExpansion(delta)).toBe(true);
  });

  test('true for source level upgrades, secrets, plugins and mcp servers', () => {
    const cases: Array<[AgentCapabilitySnapshot, AgentCapabilitySnapshot]> = [
      [snapshot({ sourceLevels: { s1: 'read' } }), snapshot({ sourceLevels: { s1: 'edit' } })],
      [snapshot({ secretNames: [] }), snapshot({ secretNames: ['api'] })],
      [
        snapshot({ enabledPlugins: { sample: false } }),
        snapshot({ enabledPlugins: { sample: true } }),
      ],
      [snapshot({ mcpServers: [] }), snapshot({ mcpServers: ['github'] })],
    ];
    for (const [before, after] of cases) {
      expect(isExpansion(capabilityDeltaOf(before, after))).toBe(true);
    }
  });

  test('false when only a mode id changes without capability movement', () => {
    const delta = capabilityDeltaOf(snapshot({ modeId: null }), snapshot({ modeId: 'review' }));
    expect(delta.modeChanged).toBe(true);
    expect(isExpansion(delta)).toBe(false);
  });
});

describe('selfRevertOf', () => {
  const lastApplied = {
    id: 'change-1',
    diff: { defaultModeId: { before: null, after: 'narrow' } } as AgentChangeDiff,
  };

  test('returns the change id for an exact undo with an untouched current value', () => {
    const candidate: AgentChangeDiff = { defaultModeId: { before: 'narrow', after: null } };
    expect(selfRevertOf(lastApplied, candidate, { defaultModeId: 'narrow' }, equals)).toBe(
      'change-1',
    );
  });

  test('rejects a different field set', () => {
    const candidate: AgentChangeDiff = {
      defaultModeId: { before: 'narrow', after: null },
      skills: { before: [], after: ['x'] },
    };
    expect(
      selfRevertOf(lastApplied, candidate, { defaultModeId: 'narrow', skills: [] }, equals),
    ).toBe(null);
  });

  test('rejects when a foreign edit moved the current value off the after value', () => {
    const candidate: AgentChangeDiff = { defaultModeId: { before: 'other', after: null } };
    expect(selfRevertOf(lastApplied, candidate, { defaultModeId: 'other' }, equals)).toBeNull();
  });

  test('rejects when the candidate does not restore the recorded before value', () => {
    const candidate: AgentChangeDiff = { defaultModeId: { before: 'narrow', after: 'wide' } };
    expect(selfRevertOf(lastApplied, candidate, { defaultModeId: 'narrow' }, equals)).toBeNull();
  });
});

describe('capabilityDeltaOf across agent modes', () => {
  const profile = (id: string, tools: string[]) => ({
    id,
    tools: tools.map((name) => ({ name, exposure: 'direct' as const })),
    skills: [],
    permissions: {},
  });

  test('a tool added to a non-default mode is an expansion even when the default mode is unchanged', () => {
    const before = snapshot({
      modeId: 'wide',
      modeProfiles: [profile('wide', ['a']), profile('narrow', ['a']), profile('default', ['a'])],
    });
    const after = snapshot({
      modeId: 'wide',
      modeProfiles: [
        profile('wide', ['a']),
        profile('narrow', ['a', 'b']),
        profile('default', ['a']),
      ],
    });
    const delta = capabilityDeltaOf(before, after);
    expect(delta.added).toEqual(['b']);
    expect(delta.removed).toEqual([]);
    expect(isExpansion(delta)).toBe(true);
  });

  test('a tool removed from one mode stays a narrowing', () => {
    const before = snapshot({
      modeProfiles: [profile('wide', ['a', 'b']), profile('default', ['a', 'b'])],
    });
    const after = snapshot({
      modeProfiles: [profile('wide', ['a']), profile('default', ['a', 'b'])],
    });
    const delta = capabilityDeltaOf(before, after);
    expect(delta.added).toEqual([]);
    expect(delta.removed).toEqual(['b']);
    expect(isExpansion(delta)).toBe(false);
  });
});
