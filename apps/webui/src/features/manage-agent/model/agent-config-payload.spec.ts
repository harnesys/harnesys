import { describe, expect, test } from 'bun:test';
import type { AgentDraft } from '@/entities/agent';
import { mergeAgentConfigFromDraft, writeCapabilities } from './agent-config-payload';

function draft(overrides: Partial<AgentDraft> = {}): AgentDraft {
  return {
    name: 'Reviewer',
    role: 'Reviewer',
    instructions: 'Review the change.',
    ...overrides,
  };
}

describe('agent config payload capabilities', () => {
  test('clearing the pack map writes an explicit empty map', () => {
    const config = mergeAgentConfigFromDraft(
      { capabilitiesJson: { files: {}, shell: {} } },
      draft({ capabilities: {} }),
    );
    expect(config.capabilitiesJson).toEqual({});
    expect(config.capabilitiesExplicit).toBe(true);
  });

  test('an explicit empty pack map survives an allowlist-only edit', () => {
    const config = mergeAgentConfigFromDraft(
      { capabilitiesJson: {}, capabilitiesExplicit: true, toolsJson: ['read'] },
      draft({ capabilities: {}, tools: null }),
    );
    expect(config.capabilitiesJson).toEqual({});
    expect(config.capabilitiesExplicit).toBe(true);
    expect(Object.keys(config.capabilitiesJson as Record<string, unknown>)).toEqual([]);
  });

  test('a preset with tools but no pack map keeps its implicit packs', () => {
    const presetConfig = {
      graphJson: { nodes: {}, edges: [] },
      budgetJson: { policy: 'ask' },
      toolsJson: ['read', 'write'],
    };
    const config = mergeAgentConfigFromDraft(
      presetConfig,
      draft({ capabilities: {}, tools: ['read', 'write'] }),
    );
    expect(config).toEqual(presetConfig);
  });

  test('a blank agent draft does not write an empty pack map', () => {
    expect(mergeAgentConfigFromDraft(undefined, draft({ capabilities: {} }))).toEqual({});
    expect(mergeAgentConfigFromDraft(undefined, draft({ capabilities: { files: {} } }))).toEqual({
      capabilitiesJson: { files: {} },
      capabilitiesExplicit: true,
    });
  });

  test('an explicitly cleared pack map writes the marker, not a legacy empty skip', () => {
    const config: Record<string, unknown> = {};
    writeCapabilities(config, undefined, {}, true);
    expect(config).toEqual({ capabilitiesJson: {}, capabilitiesExplicit: true });
  });

  test('an untouched pack map is omitted from the update', () => {
    const untouched: Record<string, unknown> = {};
    writeCapabilities(untouched, undefined, {}, false);
    expect(untouched).toEqual({});

    const untouchedGrants: Record<string, unknown> = {};
    writeCapabilities(untouchedGrants, undefined, { files: {} }, false);
    expect(untouchedGrants).toEqual({});

    const untouchedEmpty = {};
    writeCapabilities(untouchedEmpty, undefined, {}, undefined);
    expect(untouchedEmpty).toEqual({});
  });

  test('the merge keeps a touched empty map and the marker', () => {
    const config: Record<string, unknown> = {};
    writeCapabilities(config, { capabilitiesJson: { files: {} } }, {}, true);
    expect(config).toEqual({ capabilitiesJson: {}, capabilitiesExplicit: true });
  });

  test('avatar mode and live emoji choice reach the stored config', () => {
    const config = mergeAgentConfigFromDraft(
      { color: 'green' },
      draft({ avatar: 'data:image/webp;base64,AAA', avatarMode: 'emoji', avatarEmoji: 'sleepy' }),
    );
    expect(config.avatarMode).toBe('emoji');
    expect(config.avatarEmoji).toBe('sleepy');
    expect(config.avatar).toBe('data:image/webp;base64,AAA');
  });

  test('fallback models are stored in fallbackJson and cleared cleanly', () => {
    const config = mergeAgentConfigFromDraft(
      {},
      draft({
        fallbackModels: [
          { provider: 'openai', model: 'gpt-4.1-mini' },
          { provider: 'anthropic', model: 'claude-sonnet-4' },
        ],
      }),
    );
    expect(config.fallbackJson).toEqual([
      { provider: 'openai', model: 'gpt-4.1-mini' },
      { provider: 'anthropic', model: 'claude-sonnet-4' },
    ]);
    const cleared = mergeAgentConfigFromDraft(config, draft({ fallbackModels: [] }));
    expect(cleared.fallbackJson).toBeUndefined();
  });

  test('sandboxPolicy is stored on override and deleted when inherited', () => {
    const config = mergeAgentConfigFromDraft({}, draft({ sandboxPolicy: { mode: 'os' } }));
    expect(config.sandboxPolicy).toEqual({ mode: 'os' });
    const inherited = mergeAgentConfigFromDraft(config, draft({ sandboxPolicy: null }));
    expect(inherited.sandboxPolicy).toBeUndefined();
    expect(
      mergeAgentConfigFromDraft({ sandboxPolicy: { mode: 'os' } }, draft()).sandboxPolicy,
    ).toEqual({ mode: 'os' });
  });

  test('guard rules are stored in guardsJson and cleared cleanly', () => {
    const rules = [
      { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny' as const },
    ];
    const config = mergeAgentConfigFromDraft({ guards: 'legacy' }, draft({ guards: rules }));
    expect(config.guardsJson).toEqual(rules);
    expect(config.guards).toBeUndefined();
    const cleared = mergeAgentConfigFromDraft(config, draft({ guards: [] }));
    expect(cleared.guardsJson).toBeUndefined();
    expect(cleared.guards).toBeUndefined();
    expect(mergeAgentConfigFromDraft(config, draft()).guardsJson).toEqual(rules);
  });

  test('tool and action permission keys are stored in permissionsJson', () => {
    const config = mergeAgentConfigFromDraft(
      {},
      draft({
        permissions: {
          'tool:terminal': 'ask',
          'tool:terminal:read': 'allow',
          'tool:terminal:spawn': 'deny',
        },
      }),
    );
    expect(config.permissionsJson).toEqual({
      'tool:terminal': 'ask',
      'tool:terminal:read': 'allow',
      'tool:terminal:spawn': 'deny',
    });
  });
});
