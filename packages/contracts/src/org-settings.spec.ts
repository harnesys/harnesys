import { describe, expect, test } from 'bun:test';
import { RuntimeSnapshotSchema } from './org-execution-snapshot.ts';
import {
  applyOrgSettingsPatch,
  mergeOrgSettings,
  OrgSettingsCategoriesSchema,
  OrgSettingsPatchSchema,
  OrgSettingsSchema,
  splitOrgSettings,
} from './org-settings.ts';

describe('orgDailyBudgetUsd setting', () => {
  test('defaults to null and stays backward compatible', () => {
    expect(OrgSettingsSchema.parse({}).orgDailyBudgetUsd).toBeNull();
    const parsed = OrgSettingsSchema.parse({
      maxConcurrentRuns: 4,
      skillsSourceAutoLoad: false,
      timezone: 'UTC',
    });
    expect(parsed.orgDailyBudgetUsd).toBeNull();
    expect(parsed.maxConcurrentRuns).toBe(4);
  });

  test('accepts null and non-negative numbers and rejects negative or invalid values', () => {
    expect(OrgSettingsSchema.parse({ orgDailyBudgetUsd: null }).orgDailyBudgetUsd).toBeNull();
    expect(OrgSettingsSchema.parse({ orgDailyBudgetUsd: 0 }).orgDailyBudgetUsd).toBe(0);
    expect(OrgSettingsSchema.parse({ orgDailyBudgetUsd: 25.5 }).orgDailyBudgetUsd).toBe(25.5);
    for (const value of [-1, -0.01, Number.NaN, Number.POSITIVE_INFINITY, '10']) {
      expect(OrgSettingsSchema.safeParse({ orgDailyBudgetUsd: value }).success).toBe(false);
    }
  });

  test('patch schema accepts optional number/null and rejects negative values', () => {
    expect(OrgSettingsPatchSchema.safeParse({}).success).toBe(true);
    expect(OrgSettingsPatchSchema.safeParse({ orgDailyBudgetUsd: null }).success).toBe(true);
    expect(OrgSettingsPatchSchema.safeParse({ orgDailyBudgetUsd: 12 }).success).toBe(true);
    expect(OrgSettingsPatchSchema.safeParse({ orgDailyBudgetUsd: -5 }).success).toBe(false);
  });

  test('split/merge/apply patch persist, preserve and clear the budget', () => {
    const defaults = OrgSettingsSchema.parse({});
    const categories = splitOrgSettings(defaults);
    expect(categories.general.orgDailyBudgetUsd).toBeNull();

    const configured = applyOrgSettingsPatch(defaults, { orgDailyBudgetUsd: 40 });
    expect(configured.orgDailyBudgetUsd).toBe(40);
    expect(splitOrgSettings(configured).general.orgDailyBudgetUsd).toBe(40);

    const preserved = applyOrgSettingsPatch(configured, { timezone: 'UTC' });
    expect(preserved.orgDailyBudgetUsd).toBe(40);

    const cleared = applyOrgSettingsPatch(configured, { orgDailyBudgetUsd: null });
    expect(cleared.orgDailyBudgetUsd).toBeNull();

    const categoriesParsed = OrgSettingsCategoriesSchema.parse(splitOrgSettings(configured));
    expect(mergeOrgSettings(categoriesParsed).orgDailyBudgetUsd).toBe(40);
  });

  test('execution snapshot runtime mirrors the budget with a backward-compatible default', () => {
    const legacy = RuntimeSnapshotSchema.parse({
      skillsSourceAutoLoad: true,
      maxConcurrentRuns: null,
      timezone: 'UTC',
      browser: { defaultEngine: 'auto' },
      webSearch: { provider: 'duckduckgo', searxngUrl: '', maxResults: 8 },
    });
    expect(legacy.orgDailyBudgetUsd).toBeNull();
    expect(
      RuntimeSnapshotSchema.safeParse({
        ...legacy,
        orgDailyBudgetUsd: 15,
      }).success,
    ).toBe(true);
  });
});

describe('workflow runtime org settings', () => {
  test('defaults workflowAgentConcurrency to 16 and workflowsEnabled to true', () => {
    const parsed = OrgSettingsSchema.parse({});
    expect(parsed.workflowAgentConcurrency).toBe(16);
    expect(parsed.workflowsEnabled).toBe(true);
    expect(
      OrgSettingsSchema.parse({
        workflowAgentConcurrency: 1,
        workflowsEnabled: false,
      }),
    ).toMatchObject({ workflowAgentConcurrency: 1, workflowsEnabled: false });
    expect(
      OrgSettingsSchema.parse({ workflowAgentConcurrency: 256 }).workflowAgentConcurrency,
    ).toBe(256);
  });

  test('rejects out-of-range concurrency and non-boolean workflowsEnabled', () => {
    for (const value of [0, -1, 257, 1.5, '16']) {
      expect(OrgSettingsSchema.safeParse({ workflowAgentConcurrency: value }).success).toBe(false);
    }
    for (const value of ['true', 1, null]) {
      expect(OrgSettingsSchema.safeParse({ workflowsEnabled: value }).success).toBe(false);
    }
  });

  test('patch/split/merge preserve and update workflow settings', () => {
    expect(OrgSettingsPatchSchema.safeParse({ workflowAgentConcurrency: 64 }).success).toBe(true);
    expect(OrgSettingsPatchSchema.safeParse({ workflowsEnabled: false }).success).toBe(true);
    expect(OrgSettingsPatchSchema.safeParse({ workflowAgentConcurrency: 0 }).success).toBe(false);
    expect(OrgSettingsPatchSchema.safeParse({ workflowsEnabled: 'no' }).success).toBe(false);
    const defaults = OrgSettingsSchema.parse({});
    const configured = applyOrgSettingsPatch(defaults, {
      workflowAgentConcurrency: 32,
      workflowsEnabled: false,
    });
    expect(configured.workflowAgentConcurrency).toBe(32);
    expect(configured.workflowsEnabled).toBe(false);
    expect(splitOrgSettings(configured).general).toMatchObject({
      workflowAgentConcurrency: 32,
      workflowsEnabled: false,
    });
    const preserved = applyOrgSettingsPatch(configured, { maxConcurrentRuns: 3 });
    expect(preserved).toMatchObject({ workflowAgentConcurrency: 32, workflowsEnabled: false });
    const categories = OrgSettingsCategoriesSchema.parse(splitOrgSettings(configured));
    expect(mergeOrgSettings(categories)).toMatchObject({
      workflowAgentConcurrency: 32,
      workflowsEnabled: false,
    });
  });

  test('execution snapshot runtime mirrors workflow settings with legacy defaults', () => {
    const legacy = RuntimeSnapshotSchema.parse({
      skillsSourceAutoLoad: true,
      maxConcurrentRuns: null,
      timezone: 'UTC',
      browser: { defaultEngine: 'auto' },
      webSearch: { provider: 'duckduckgo', searxngUrl: '', maxResults: 8 },
    });
    expect(legacy.workflowAgentConcurrency).toBe(16);
    expect(legacy.workflowsEnabled).toBe(true);
    expect(
      RuntimeSnapshotSchema.parse({
        ...legacy,
        workflowAgentConcurrency: 8,
        workflowsEnabled: false,
      }),
    ).toMatchObject({ workflowAgentConcurrency: 8, workflowsEnabled: false });
  });
});
