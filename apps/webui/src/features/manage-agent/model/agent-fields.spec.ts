import { describe, expect, test } from 'bun:test';
import type { ProviderPublic } from '@harnesys/studio-shared';
import { agentFieldsFrom, agentFieldsSchema, toAgentDraft } from './agent-fields.ts';
import { generationDefaults } from './generation-specs.ts';

const MODEL_ID = 'test-model';
const provider: ProviderPublic = {
  id: 'p1',
  name: 'Test',
  driver: 'openai',
  enabled: true,
  hasKey: true,
  models: [
    {
      id: MODEL_ID,
      name: 'Test Model',
      kind: 'chat',
      metadata: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      missing: [],
      verified: true,
      efforts: [],
    },
  ],
};

describe('generationDefaults', () => {
  test('seeds formatted fallbacks for every visible slider', () => {
    const defaults = generationDefaults(MODEL_ID, [provider]);
    expect(defaults.temperature).toBe('1.00');
    expect(defaults.topP).toBe('1.00');
    expect(defaults.frequencyPenalty).toBe('0.00');
    expect(defaults.presencePenalty).toBe('0.00');
    expect(defaults.seed).toBeUndefined();
    expect(defaults.maxTokens).toBeUndefined();
  });

  test('seeds nothing for an unknown model', () => {
    expect(generationDefaults('missing', [provider])).toEqual({});
    expect(generationDefaults(null, [provider])).toEqual({});
  });
});

describe('context and tool output knobs', () => {
  test('spawn limits and tool output settings round-trip through the draft', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      generation: {
        context: { spawnResultHeadChars: 6000, spawnResultTailChars: 2000 },
      },
      toolOutput: { maxChars: 5000, headChars: 1000, tailChars: 500, redactSecrets: true },
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.ctxSpawnHeadChars).toBe(6000);
    expect(parsed.ctxSpawnTailChars).toBe(2000);
    expect(parsed.toolOutputRedactSecrets).toBe(true);
    const draft = toAgentDraft(parsed);
    expect(draft.generation?.context).toEqual({
      spawnResultHeadChars: 6000,
      spawnResultTailChars: 2000,
    });
    expect(draft.toolOutput).toEqual({
      maxChars: 5000,
      headChars: 1000,
      tailChars: 500,
      redactSecrets: true,
    });
  });

  test('empty knobs stay empty so the server defaults apply', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
    });
    const parsed = agentFieldsSchema.parse(fields);
    const draft = toAgentDraft(parsed);
    expect(draft.toolOutput).toBeNull();
    expect(draft.generation?.context).toBeUndefined();
    expect(draft.maxConcurrentRuns).toBeNull();
    expect(parsed.sandboxPolicyMode).toBe('inherit');
    expect(draft.sandboxPolicy).toBeNull();
  });

  test('fallback models round-trip through the draft and drop non-provider fields', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      fallbackModels: [
        { provider: 'openai', model: 'gpt-4.1', effort: 'high' } as never,
        { provider: 'anthropic', model: 'claude-sonnet-4' },
      ],
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(toAgentDraft(parsed).fallbackModels).toEqual([
      { provider: 'openai', model: 'gpt-4.1' },
      { provider: 'anthropic', model: 'claude-sonnet-4' },
    ]);
  });

  test('auto mode overrides round-trip and an empty agent override clears', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      autoMode: { enabled: true, modelId: 'm-1', prompt: 'Allow reads.' },
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.autoModeEnabled).toBe('on');
    expect(parsed.autoModeModelId).toBe('m-1');
    expect(toAgentDraft(parsed).autoMode).toEqual({
      enabled: true,
      modelId: 'm-1',
      prompt: 'Allow reads.',
    });
    const inherited = agentFieldsSchema.parse(
      agentFieldsFrom({ name: 'Coder', role: 'Operator', instructions: '' }),
    );
    expect(toAgentDraft(inherited).autoMode).toBeNull();
  });

  test('concurrent run limit round-trips through the draft', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      maxConcurrentRuns: 3,
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.maxConcurrentRuns).toBe(3);
    expect(toAgentDraft(parsed).maxConcurrentRuns).toBe(3);
  });

  test('host protection override round-trips inherit, off, and os', () => {
    const inherit = agentFieldsSchema.parse(
      agentFieldsFrom({ name: 'Coder', role: 'Operator', instructions: '' }),
    );
    expect(inherit.sandboxPolicyMode).toBe('inherit');
    expect(toAgentDraft(inherit).sandboxPolicy).toBeNull();
    const off = agentFieldsSchema.parse(
      agentFieldsFrom({
        name: 'Coder',
        role: 'Operator',
        instructions: '',
        sandboxPolicy: { mode: 'off' },
      }),
    );
    expect(toAgentDraft(off).sandboxPolicy).toEqual({ mode: 'off' });
    const os = agentFieldsSchema.parse(
      agentFieldsFrom({
        name: 'Coder',
        role: 'Operator',
        instructions: '',
        sandboxPolicy: { mode: 'os', network: 'allow' },
      }),
    );
    expect(toAgentDraft(os).sandboxPolicy).toEqual({ mode: 'os' });
  });

  test('tool and action permission keys round-trip and legacy operation keys drop', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      permissions: {
        process: 'ask',
        'tool:terminal': 'deny',
        'tool:terminal:read': 'allow',
      },
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(toAgentDraft(parsed).permissions).toEqual({
      'tool:terminal': 'deny',
      'tool:terminal:read': 'allow',
    });
  });

  test('tool guard rules round-trip through the form and draft', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      guards: [
        { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny', reason: 'no' },
        { tool: 'delete_file', decision: 'deny' },
      ],
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.guards).toHaveLength(2);
    expect(toAgentDraft(parsed).guards).toEqual([
      { id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny', reason: 'no' },
      { tool: 'delete_file', decision: 'deny' },
    ]);
    expect(
      toAgentDraft(
        agentFieldsSchema.parse(
          agentFieldsFrom({ name: 'Coder', role: 'Operator', instructions: '' }),
        ),
      ).guards,
    ).toEqual([]);
  });

  test('guard rule validation rejects empty tools and broken globs', () => {
    const base = agentFieldsFrom({ name: 'Coder', role: 'Operator', instructions: '' });
    const emptyTool = agentFieldsSchema.safeParse({
      ...base,
      guards: [{ id: '', tool: '', path: '', decision: 'deny', reason: '' }],
    });
    expect(emptyTool.success).toBe(false);
    if (!emptyTool.success) {
      expect(emptyTool.error.issues[0]?.path).toEqual(['guards', 0, 'tool']);
      expect(emptyTool.error.issues[0]?.message).toBe('Tool name or glob is required');
    }
    const brokenGlob = agentFieldsSchema.safeParse({
      ...base,
      guards: [{ id: '', tool: 'edit_*', path: '[oops', decision: 'deny', reason: '' }],
    });
    expect(brokenGlob.success).toBe(false);
    if (!brokenGlob.success) {
      expect(brokenGlob.error.issues[0]?.path).toEqual(['guards', 0, 'path']);
      expect(brokenGlob.error.issues[0]?.message).toContain('Invalid path glob');
    }
  });

  test('avatar mode and live emoji choice round-trip through the draft', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
      color: 'cyan',
      avatar: null,
      avatarMode: 'emoji',
      avatarEmoji: 'orbit',
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.avatarMode).toBe('emoji');
    expect(parsed.avatarEmoji).toBe('orbit');
    const draft = toAgentDraft(parsed);
    expect(draft.avatarMode).toBe('emoji');
    expect(draft.avatarEmoji).toBe('orbit');
  });

  test('harness engine effort and options round-trip and prune empty values', () => {
    const fields = agentFieldsFrom({
      name: 'Harness Coder',
      role: 'Operator',
      instructions: '',
      engine: {
        kind: 'harness',
        driver: 'claude',
        model: 'claude-sonnet-4',
        effort: 'high',
        mode: 'plan',
        options: {
          sandbox: true,
          empty: '  ',
          list: ['a', ' b '],
          blankList: [],
        },
      },
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.engineEffort).toBe('high');
    expect(parsed.engineOptions).toEqual({
      sandbox: true,
      empty: '  ',
      list: ['a', ' b '],
      blankList: [],
    });
    expect(toAgentDraft(parsed).engine).toEqual({
      kind: 'harness',
      driver: 'claude',
      model: 'claude-sonnet-4',
      effort: 'high',
      mode: 'plan',
      options: { sandbox: true, list: ['a', 'b'] },
    });
  });

  test('empty harness engine overrides are omitted from the draft', () => {
    const fields = agentFieldsFrom({
      name: 'Harness Coder',
      role: 'Operator',
      instructions: '',
      engine: { kind: 'harness', driver: 'codex', model: '', effort: '', mode: '' },
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.engineEffort).toBe('');
    expect(parsed.engineOptions).toEqual({});
    expect(toAgentDraft(parsed).engine).toEqual({ kind: 'harness', driver: 'codex' });
  });

  test('legacy agents without explicit avatar fields default to initials and the first mascot', () => {
    const fields = agentFieldsFrom({
      name: 'Coder',
      role: 'Operator',
      instructions: '',
    });
    const parsed = agentFieldsSchema.parse(fields);
    expect(parsed.avatarMode).toBe('initials');
    expect(parsed.avatarEmoji).toBe('cyclops');
  });
});
