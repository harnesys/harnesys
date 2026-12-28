// biome-ignore-all lint/style/noExcessiveLinesPerFile: mapper coverage stays with the mapper contract
import { describe, expect, test } from 'bun:test';
import { DEFAULT_MODE_ID, defaultAgentCompaction } from '@harnesys/studio-shared';
import { modeByIdOf, modesFromConfig, toAgentDefinition } from './agent-definition.mapper.ts';

function recordOf(config: Record<string, unknown>) {
  return {
    id: 'agent-1',
    orgId: 'org-1',
    name: 'Agent',
    role: 'worker',
    instructions: 'work',
    budgetUsdDaily: null,
    level: 'delegate' as const,
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active' as const,
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    config,
    hooks: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

describe('modesFromConfig', () => {
  test('absent or malformed modesJson yields an empty list', () => {
    expect(modesFromConfig({})).toEqual([]);
    expect(modesFromConfig({ modesJson: 'yes' })).toEqual([]);
    expect(modesFromConfig({ modesJson: { id: 'x' } })).toEqual([]);
  });

  test('drops entries without a valid id, with the reserved default id, or with an empty name', () => {
    const modes = modesFromConfig({
      modesJson: [
        { id: 'Bad Id', name: 'no spaces' },
        { id: DEFAULT_MODE_ID, name: 'Default' },
        { id: 'valid', name: '' },
        { id: 'valid', name: 'Valid' },
      ],
    });
    expect(modes.map((mode) => mode.id)).toEqual(['valid']);
  });

  test('passes through packs, disabledTools and exposure on a valid mode', () => {
    const raw = {
      id: 'plan',
      name: 'Plan',
      packs: { shell: true, files: null, web: { exposure: { search: 'deferred' as const } } },
      disabledTools: ['shell_write'],
      exposure: { search: 'deferred' as const },
    };
    expect(modesFromConfig({ modesJson: [raw] })).toEqual([raw]);
  });
});

describe('modeByIdOf', () => {
  test('finds a mode by id, undefined otherwise', () => {
    const modes = modesFromConfig({ modesJson: [{ id: 'plan', name: 'Plan' }] });
    expect(modeByIdOf(modes, 'plan')?.name).toBe('Plan');
    expect(modeByIdOf(modes, 'other')).toBeUndefined();
    expect(modeByIdOf(modes, undefined)).toBeUndefined();
  });
});

describe('toAgentDefinition engine', () => {
  test('reads harness engine config and ignores graph engine', () => {
    const def = toAgentDefinition(
      recordOf({
        engineJson: {
          kind: 'harness',
          driver: 'opencode',
          model: 'provider/model',
          mode: 'build',
        },
      }),
    );
    expect(def.engine).toEqual({
      kind: 'harness',
      driver: 'opencode',
      model: 'provider/model',
      mode: 'build',
    });
    expect(toAgentDefinition(recordOf({ engineJson: { kind: 'graph' } })).engine).toBeUndefined();
  });

  test('warns and falls back to graph for malformed engine config', () => {
    const warnings: string[] = [];
    const def = toAgentDefinition(recordOf({ engineJson: { kind: 'harness' } }), (reason) =>
      warnings.push(reason),
    );
    expect(def.engine).toBeUndefined();
    expect(warnings.some((warning) => warning.includes('engine config ignored'))).toBe(true);
  });
});

describe('toAgentDefinition memoryPolicy', () => {
  test('valid memoryPolicyJson is parsed with defaults merged in', () => {
    const def = toAgentDefinition(recordOf({ memoryPolicyJson: { enforce: true, minSteps: 7 } }));
    expect(def.memoryPolicy).toEqual({
      read: true,
      consolidate: false,
      reflect: false,
      enforce: true,
      promote: false,
      minSteps: 7,
      maxNudges: 1,
      reflectInterval: 24,
      decayHalfLifeDays: 30,
      promoteThreshold: 8,
      promoteConfidence: 0.5,
      projectLimit: 20,
      projectBudgetTokens: 800,
      pinBudgetTokens: 1500,
      relevanceTopK: 8,
      relevanceMinChars: 1,
      factClipChars: 200,
      projectMinScore: 0,
      projectTopRatio: 0,
      projectBackfillHot: true,
      projectPerMessage: true,
      searchMinScore: 0,
      searchTopRatio: 0,
      searchDefaultK: 10,
      searchEmptyHint: true,
      writeDedupeMode: 'warn',
      writeDedupeThreshold: 0.9,
      requireLongKey: false,
      accessTouchOnProject: false,
      accessTouchOnSearch: false,
      accessTouchOnGet: true,
      consolidateMinConfidence: 0,
      promoteOnMissingModel: false,
      extractMaxEvents: 200,
      extractMaxInputChars: 0,
      reconcileFactsLimit: 100,
      reflectFactsLimit: 100,
      reflectEpisodicLimit: 50,
      promoteCandidatesLimit: 30,
      retrievalLog: false,
      retrievalLogDays: 14,
      searchLexicalWeight: 1.5,
      searchRelevanceWeight: 0.01,
    });
  });

  test('garbage or absent memoryPolicyJson leaves memoryPolicy undefined', () => {
    const def = toAgentDefinition(recordOf({ memoryPolicyJson: 'garbage' }));
    expect(def.memoryPolicy).toBeUndefined();
    const bare = toAgentDefinition(recordOf({}));
    expect(bare.memoryPolicy).toBeUndefined();
  });

  test('consolidateModelId survives the parse round-trip', () => {
    const def = toAgentDefinition(
      recordOf({ memoryPolicyJson: { consolidateModelId: 'model-uuid-1' } }),
    );
    expect(def.memoryPolicy?.consolidateModelId).toBe('model-uuid-1');
  });
});

describe('toAgentDefinition generation', () => {
  test('config.generation is mapped to the top-level generation handle', () => {
    const generation = {
      temperature: 0.3,
      streamIdleTimeoutMs: 90_000,
      context: { lengthCutContinuations: 1 },
    };
    const def = toAgentDefinition(recordOf({ generation }));
    expect(def.generation).toEqual(generation);
  });

  test('absent generation leaves the handle undefined so server defaults apply', () => {
    const def = toAgentDefinition(recordOf({}));
    expect(def.generation).toBeUndefined();
  });
});

describe('toAgentDefinition tools and pack declarations', () => {
  test('absent config keeps legacy defaults and leaves tools undefined', () => {
    const def = toAgentDefinition(recordOf({}));
    expect(def.packs).toEqual({ core: {}, files: {}, shell: {} });
    expect(def.packDeclarations).toEqual({ core: true, files: true, shell: true });
    expect(def.tools).toBeUndefined();
  });

  test('explicit toolsJson is canonicalized and echoed as the allowlist', () => {
    const def = toAgentDefinition(recordOf({ toolsJson: ['Bash', 'shell'] }));
    expect(def.tools).toEqual(['shell']);
  });

  test('owner-disabled packs survive as packDeclarations while packs stays enabled-only', () => {
    const def = toAgentDefinition(
      recordOf({ capabilitiesJson: { files: false, shell: true }, toolsJson: [] }),
    );
    expect(def.packs).toEqual({ shell: {} });
    expect(def.packDeclarations).toEqual({ files: false, shell: {} });
  });

  test('malformed tools config warns and fails closed to an empty allowlist', () => {
    const warnings: string[] = [];
    const def = toAgentDefinition(recordOf({ toolsJson: [42] }), (reason) => warnings.push(reason));
    expect(def.tools).toEqual([]);
    expect(warnings.some((reason) => reason.includes('tools config ignored'))).toBe(true);
  });

  test('invalid pack values warn and stay disabled instead of looking owner-disabled', () => {
    const warnings: string[] = [];
    const def = toAgentDefinition(
      recordOf({ capabilitiesJson: { files: { disabledTools: 'write_file' } } }),
      (reason) => warnings.push(reason),
    );
    expect(def.packs).toEqual({});
    expect(def.packDeclarations).toEqual({ files: null });
    expect(def.packConfigIssues).toEqual([
      { pack: 'files', reason: 'disabledTools must be an array of strings' },
    ]);
    expect(warnings.some((reason) => reason.includes('packs.files'))).toBe(true);
  });
});

describe('toAgentDefinition compaction', () => {
  test('absent key falls back to the spec default so presets get compaction', () => {
    const def = toAgentDefinition(recordOf({}));
    expect(def.compaction).toEqual(defaultAgentCompaction());
  });

  test('explicit null is a native always-on mechanism: falls back to the default', () => {
    const def = toAgentDefinition(recordOf({ compactionJson: null }));
    expect(def.compaction).toEqual(defaultAgentCompaction());
  });

  test('configured port ref is passed through', () => {
    const ref = {
      name: 'threshold-summary',
      spec: { thresholdRatio: 0.6, auto: true, summaryModel: { provider: 'p', model: 'm' } },
    };
    const def = toAgentDefinition(recordOf({ compactionJson: ref }));
    expect(def.compaction).toEqual(ref);
  });

  test('malformed value falls back to the default', () => {
    const def = toAgentDefinition(recordOf({ compactionJson: 'yes' }));
    expect(def.compaction).toEqual(defaultAgentCompaction());
  });

  test('absolute maxContextTokens and protectTokens pass through', () => {
    const ref = {
      name: 'threshold-summary',
      spec: { maxContextTokens: 200_000, protectTokens: 24_000, auto: true },
    };
    const def = toAgentDefinition(recordOf({ compactionJson: ref }));
    expect(def.compaction).toEqual(ref);
  });

  test('absolute budget together with a legacy ratio is accepted', () => {
    const ref = {
      name: 'threshold-summary',
      spec: { maxContextTokens: 200_000, thresholdRatio: 0.6, protectRecentRatio: 0.1 },
    };
    const def = toAgentDefinition(recordOf({ compactionJson: ref }));
    expect(def.compaction).toEqual(ref);
  });

  test('protectTokens at or above maxContextTokens no longer throws: ref passes through with a warning', () => {
    const ref = {
      name: 'threshold-summary',
      spec: { maxContextTokens: 100_000, protectTokens: 100_000 },
    };
    const warnings: string[] = [];
    const def = toAgentDefinition(recordOf({ compactionJson: ref }), (reason) =>
      warnings.push(reason),
    );
    expect(def.compaction).toEqual(ref);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('compaction config normalized');
    expect(warnings[0]).toContain('protectTokens');
  });

  test('non-positive token budgets no longer throw: ref passes through with a warning', () => {
    for (const spec of [{ maxContextTokens: 0 }, { protectTokens: -1 }]) {
      const ref = { name: 'threshold-summary', spec };
      const warnings: string[] = [];
      const def = toAgentDefinition(recordOf({ compactionJson: ref }), (reason) =>
        warnings.push(reason),
      );
      expect(def.compaction).toEqual(ref);
      expect(warnings).toHaveLength(1);
    }
  });

  test('ratios outside their ranges no longer throw: ref passes through with a warning', () => {
    const normalized = [
      { thresholdRatio: 0.05 },
      { thresholdRatio: 1.4 },
      { protectRecentRatio: 1.2 },
      { outputReserveRatio: 0.95 },
      { outputReserveRatio: -0.1 },
    ];
    for (const spec of normalized) {
      const ref = { name: 'threshold-summary', spec };
      const warnings: string[] = [];
      const def = toAgentDefinition(recordOf({ compactionJson: ref }), (reason) =>
        warnings.push(reason),
      );
      expect(def.compaction).toEqual(ref);
      expect(warnings).toHaveLength(1);
    }
  });

  test('legacy out-of-range thresholdRatio assembles without throwing', () => {
    const ref = { name: 'threshold-summary', spec: { thresholdRatio: 1.5 } };
    const warnings: string[] = [];
    const def = toAgentDefinition(recordOf({ compactionJson: ref }), (reason) =>
      warnings.push(reason),
    );
    expect(def.compaction).toEqual(ref);
    expect(warnings[0]).toContain('thresholdRatio');
  });

  test('a valid spec produces no warning', () => {
    const ref = {
      name: 'threshold-summary',
      spec: { maxContextTokens: 200_000, protectTokens: 24_000, thresholdRatio: 0.6 },
    };
    const warnings: string[] = [];
    toAgentDefinition(recordOf({ compactionJson: ref }), (reason) => warnings.push(reason));
    expect(warnings).toHaveLength(0);
  });
});

describe('observability config', () => {
  test('maps graphTrace and rawRequests from observabilityJson', () => {
    const def = toAgentDefinition(
      recordOf({ observabilityJson: { graphTrace: true, rawRequests: 'meta' } }),
    );
    expect(def.observability).toEqual({ graphTrace: true, rawRequests: 'meta' });
  });

  test('drops graphTrace when it is not enabled', () => {
    expect(
      toAgentDefinition(recordOf({ observabilityJson: { graphTrace: false } })).observability,
    ).toBeUndefined();
    expect(toAgentDefinition(recordOf({})).observability).toBeUndefined();
  });
});
