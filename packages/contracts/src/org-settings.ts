// biome-ignore-all lint/style/noExcessiveLinesPerFile: org settings categories stay in one schema file
import { z } from 'zod';
import {
  type AutoModeSettings,
  AutoModeSettingsPatchSchema,
  AutoModeSettingsSchema,
  DEFAULT_AUTO_MODE_SETTINGS,
} from './auto-mode.ts';
import { isValidCronField } from './cron-expression.ts';
import {
  WORKFLOW_AGENT_CONCURRENCY_DEFAULT,
  WORKFLOW_AGENT_CONCURRENCY_MAX,
  WORKFLOW_AGENT_CONCURRENCY_MIN,
} from './workflows-common.ts';

export function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const ENGINE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const BrowserDefaultEngineSchema = z.union([
  z.literal('auto'),
  z.string().regex(ENGINE_ID_PATTERN, { message: 'invalid engine id' }),
]);
export type BrowserDefaultEngine = z.infer<typeof BrowserDefaultEngineSchema>;

const BrowserSettingsShape = {
  defaultEngine: BrowserDefaultEngineSchema,
};

export const BrowserSettingsSchema = z.object({
  defaultEngine: BrowserSettingsShape.defaultEngine.default('auto'),
});
export type BrowserSettings = z.infer<typeof BrowserSettingsSchema>;

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = BrowserSettingsSchema.parse({});

export const WEB_SEARCH_PROVIDER_NAMES = ['duckduckgo', 'searxng'] as const;
export const WebSearchProviderSchema = z.enum(WEB_SEARCH_PROVIDER_NAMES);
export type WebSearchProvider = z.infer<typeof WebSearchProviderSchema>;

export const WEB_SEARCH_MAX_RESULTS_MIN = 1;
export const WEB_SEARCH_MAX_RESULTS_MAX = 20;
export const WEB_SEARCH_MAX_RESULTS_DEFAULT = 8;
export const DEFAULT_SEARXNG_URL = 'http://localhost:8888';

const WebSearchSettingsShape = {
  provider: WebSearchProviderSchema,
  searxngUrl: z.string(),
  maxResults: z.number().int().min(WEB_SEARCH_MAX_RESULTS_MIN).max(WEB_SEARCH_MAX_RESULTS_MAX),
};

export const WebSearchSettingsSchema = z.object({
  provider: WebSearchSettingsShape.provider.default('duckduckgo'),
  searxngUrl: WebSearchSettingsShape.searxngUrl.default(''),
  maxResults: WebSearchSettingsShape.maxResults.default(WEB_SEARCH_MAX_RESULTS_DEFAULT),
});
export type WebSearchSettings = z.infer<typeof WebSearchSettingsSchema>;

export const DEFAULT_WEB_SEARCH_SETTINGS: WebSearchSettings = WebSearchSettingsSchema.parse({});

export const ToolchainModeSchema = z.enum(['auto', 'custom']);
export type ToolchainMode = z.infer<typeof ToolchainModeSchema>;

const ToolchainSettingsShape = {
  mode: ToolchainModeSchema,
  shell: z.string(),
  node: z.string(),
  python: z.string(),
  rust: z.string(),
  go: z.string(),
  extraPathDirs: z.array(z.string()),
  commandOverrides: z.record(z.string(), z.string()),
};

export const ToolchainSettingsSchema = z.object({
  mode: ToolchainSettingsShape.mode.default('auto'),
  shell: ToolchainSettingsShape.shell.default('auto'),
  node: ToolchainSettingsShape.node.default('auto'),
  python: ToolchainSettingsShape.python.default('auto'),
  rust: ToolchainSettingsShape.rust.default('auto'),
  go: ToolchainSettingsShape.go.default('auto'),
  extraPathDirs: ToolchainSettingsShape.extraPathDirs.default([]),
  commandOverrides: ToolchainSettingsShape.commandOverrides.default({}),
});
export type ToolchainSettings = z.infer<typeof ToolchainSettingsSchema>;

export const LIVE_FLUSH_MS_MIN = 50;
export const LIVE_FLUSH_MS_MAX = 2000;
export const LIVE_FLUSH_MS_DEFAULT = 100;
export const JOURNAL_BATCH_MIN = 1;
export const JOURNAL_BATCH_MAX = 64;
export const JOURNAL_BATCH_DEFAULT = 16;

const DeliverySettingsShape = {
  liveFlushMs: z.number().int().min(LIVE_FLUSH_MS_MIN).max(LIVE_FLUSH_MS_MAX),
  journalBatch: z.number().int().min(JOURNAL_BATCH_MIN).max(JOURNAL_BATCH_MAX),
};

export const DeliverySettingsSchema = z.object({
  liveFlushMs: DeliverySettingsShape.liveFlushMs.default(LIVE_FLUSH_MS_DEFAULT),
  journalBatch: DeliverySettingsShape.journalBatch.default(JOURNAL_BATCH_DEFAULT),
});
export type DeliverySettings = z.infer<typeof DeliverySettingsSchema>;

export const DELIVERY_DEFAULTS: DeliverySettings = DeliverySettingsSchema.parse({});

export const COMMIT_INSTRUCTIONS_MAX = 4000;

export const DEFAULT_COMMIT_INSTRUCTIONS = [
  'Conventional Commits: type(scope): imperative lowercase summary, no period.',
  'Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert.',
  'Add a blank line and a short body only for non-trivial changes.',
  'Plain text only: no quotes, code fences, markdown, or explanations.',
].join(' ');

const VcsSettingsShape = {
  commitModelId: z.string(),
  commitInstructions: z.string().max(COMMIT_INSTRUCTIONS_MAX),
};

export const VcsSettingsSchema = z.object({
  commitModelId: VcsSettingsShape.commitModelId.default(''),
  commitInstructions: VcsSettingsShape.commitInstructions.default(DEFAULT_COMMIT_INSTRUCTIONS),
});
export type VcsSettings = z.infer<typeof VcsSettingsSchema>;

export const DEFAULT_VCS_SETTINGS: VcsSettings = VcsSettingsSchema.parse({});

export const PROMPT_ENHANCER_INSTRUCTIONS_MAX = 4000;

export const DEFAULT_PROMPT_ENHANCER_INSTRUCTIONS = [
  "Preserve the user's language, intent, names, technical terms, and constraints.",
  'Remove filler, repetitions, and dictation artifacts; organize with short paragraphs or bullet lines when helpful.',
  'Do not execute the request or add new requirements, facts, or opinions.',
].join(' ');

const PromptEnhancerSettingsShape = {
  modelId: z.string(),
  instructions: z.string().max(PROMPT_ENHANCER_INSTRUCTIONS_MAX),
};

export const PromptEnhancerSettingsSchema = z.object({
  modelId: PromptEnhancerSettingsShape.modelId.default(''),
  instructions: PromptEnhancerSettingsShape.instructions.default(
    DEFAULT_PROMPT_ENHANCER_INSTRUCTIONS,
  ),
});
export type PromptEnhancerSettings = z.infer<typeof PromptEnhancerSettingsSchema>;

export const DEFAULT_PROMPT_ENHANCER_SETTINGS: PromptEnhancerSettings =
  PromptEnhancerSettingsSchema.parse({});

const OnboardingSettingsShape = {
  starterBoardSeeded: z.boolean(),
};

export const OnboardingSettingsSchema = z.object({
  starterBoardSeeded: OnboardingSettingsShape.starterBoardSeeded.default(false),
});
export type OnboardingSettings = z.infer<typeof OnboardingSettingsSchema>;

export const DEFAULT_ONBOARDING_SETTINGS: OnboardingSettings = OnboardingSettingsSchema.parse({});

export const SkillsPolicySchema = z.enum(['open', 'restricted']);
export type SkillsPolicy = z.infer<typeof SkillsPolicySchema>;

export const ARCHIVE_CLEANUP_KINDS = [
  'inbox',
  'terminals',
  'automations',
  'evals',
  'workflows',
  'workflowRuns',
  'dashboards',
  'boards',
  'issues',
  'threads',
] as const;
export const ArchiveCleanupKindSchema = z.enum(ARCHIVE_CLEANUP_KINDS);
export type ArchiveCleanupKind = z.infer<typeof ArchiveCleanupKindSchema>;

export const ARCHIVE_RETENTION_DAYS_MIN = 1;
export const ARCHIVE_RETENTION_DAYS_MAX = 3650;
export const ARCHIVE_RETENTION_DAYS_DEFAULT = 30;
export const ARCHIVE_RETENTION_SCHEDULE_DEFAULT = '0 3 * * *';

/** Pure 5-field cron validator (`minute hour day-of-month month day-of-week`). */
export function isValidCronExpression(expression: string): boolean {
  const fields = expression.trim().split(/\s+/);
  return fields.length === 5 && fields.every((field, index) => isValidCronField(field, index));
}

const ArchiveRetentionSettingsShape = {
  enabled: z.boolean(),
  retentionDays: z.number().int().min(ARCHIVE_RETENTION_DAYS_MIN).max(ARCHIVE_RETENTION_DAYS_MAX),
  schedule: z
    .string()
    .refine(isValidCronExpression, { message: 'invalid 5-field cron expression' }),
  excludedKinds: z.array(ArchiveCleanupKindSchema),
};

export const ArchiveRetentionSettingsSchema = z.object({
  enabled: ArchiveRetentionSettingsShape.enabled.default(false),
  retentionDays: ArchiveRetentionSettingsShape.retentionDays.default(
    ARCHIVE_RETENTION_DAYS_DEFAULT,
  ),
  schedule: ArchiveRetentionSettingsShape.schedule.default(ARCHIVE_RETENTION_SCHEDULE_DEFAULT),
  excludedKinds: ArchiveRetentionSettingsShape.excludedKinds.default([]),
});
export type ArchiveRetentionSettings = z.infer<typeof ArchiveRetentionSettingsSchema>;

export const DEFAULT_ARCHIVE_RETENTION_SETTINGS: ArchiveRetentionSettings =
  ArchiveRetentionSettingsSchema.parse({});
export const ARCHIVE_RETENTION_DEFAULTS: ArchiveRetentionSettings =
  DEFAULT_ARCHIVE_RETENTION_SETTINGS;

const GeneralSettingsShape = {
  /** Model id used only to seed graph nodes when creating agents; never read at runtime. */
  defaultModelId: z.string(),
  skillsSourceAutoLoad: z.boolean(),
  /** Org-level kill switch for the whole skills feature (tools and context). */
  skillsEnabled: z.boolean(),
  /** Org-wide skill availability policy: open serves every org-visible skill; restricted keeps grant allowlists. */
  skillsPolicy: SkillsPolicySchema,
  maxConcurrentRuns: z.number().int().positive().nullable(),
  orgDailyBudgetUsd: z.number().finite().nonnegative().nullable(),
  workflowAgentConcurrency: z
    .number()
    .int()
    .min(WORKFLOW_AGENT_CONCURRENCY_MIN)
    .max(WORKFLOW_AGENT_CONCURRENCY_MAX),
  workflowsEnabled: z.boolean(),
  timezone: z.string().refine(isIanaTimeZone, { message: 'unknown timezone' }),
  archiveRetention: ArchiveRetentionSettingsSchema,
};

export const GeneralSettingsSchema = z.object({
  defaultModelId: GeneralSettingsShape.defaultModelId.default(''),
  skillsSourceAutoLoad: GeneralSettingsShape.skillsSourceAutoLoad.default(true),
  skillsEnabled: GeneralSettingsShape.skillsEnabled.default(true),
  skillsPolicy: GeneralSettingsShape.skillsPolicy.default('open'),
  maxConcurrentRuns: GeneralSettingsShape.maxConcurrentRuns.default(null),
  orgDailyBudgetUsd: GeneralSettingsShape.orgDailyBudgetUsd.default(null),
  workflowAgentConcurrency: GeneralSettingsShape.workflowAgentConcurrency.default(
    WORKFLOW_AGENT_CONCURRENCY_DEFAULT,
  ),
  workflowsEnabled: GeneralSettingsShape.workflowsEnabled.default(true),
  timezone: GeneralSettingsShape.timezone.default('UTC'),
  archiveRetention: GeneralSettingsShape.archiveRetention.default(
    DEFAULT_ARCHIVE_RETENTION_SETTINGS,
  ),
});
export type GeneralSettings = z.infer<typeof GeneralSettingsSchema>;

export const OrgSettingsSchema = z.object({
  ...GeneralSettingsSchema.shape,
  browser: BrowserSettingsSchema.default(DEFAULT_BROWSER_SETTINGS),
  webSearch: WebSearchSettingsSchema.default(DEFAULT_WEB_SEARCH_SETTINGS),
  toolchain: ToolchainSettingsSchema.default(ToolchainSettingsSchema.parse({})),
  delivery: DeliverySettingsSchema.default(DELIVERY_DEFAULTS),
  vcs: VcsSettingsSchema.default(DEFAULT_VCS_SETTINGS),
  promptEnhancer: PromptEnhancerSettingsSchema.default(DEFAULT_PROMPT_ENHANCER_SETTINGS),
  onboarding: OnboardingSettingsSchema.default(DEFAULT_ONBOARDING_SETTINGS),
  autoMode: AutoModeSettingsSchema.default(DEFAULT_AUTO_MODE_SETTINGS),
});
export type OrgSettings = z.infer<typeof OrgSettingsSchema>;

export const OrgSettingsPatchSchema = z.object({
  ...z.object(GeneralSettingsShape).partial().shape,
  archiveRetention: z.object(ArchiveRetentionSettingsShape).partial().optional(),
  browser: z.object(BrowserSettingsShape).partial().optional(),
  webSearch: z.object(WebSearchSettingsShape).partial().optional(),
  toolchain: z.object(ToolchainSettingsShape).partial().optional(),
  delivery: z.object(DeliverySettingsShape).partial().optional(),
  vcs: z.object(VcsSettingsShape).partial().optional(),
  promptEnhancer: z.object(PromptEnhancerSettingsShape).partial().optional(),
  onboarding: z.object(OnboardingSettingsShape).partial().optional(),
  autoMode: AutoModeSettingsPatchSchema.optional(),
});
export type OrgSettingsPatch = z.infer<typeof OrgSettingsPatchSchema>;

export interface OrgSettingsCategories {
  general: GeneralSettings;
  browser: BrowserSettings;
  webSearch: WebSearchSettings;
  toolchain: ToolchainSettings;
  delivery: DeliverySettings;
  vcs: VcsSettings;
  promptEnhancer: PromptEnhancerSettings;
  onboarding: OnboardingSettings;
  autoMode: AutoModeSettings;
}

export function splitOrgSettings(settings: OrgSettings): OrgSettingsCategories {
  return {
    general: {
      defaultModelId: settings.defaultModelId,
      skillsSourceAutoLoad: settings.skillsSourceAutoLoad,
      skillsEnabled: settings.skillsEnabled,
      skillsPolicy: settings.skillsPolicy,
      maxConcurrentRuns: settings.maxConcurrentRuns,
      orgDailyBudgetUsd: settings.orgDailyBudgetUsd,
      workflowAgentConcurrency: settings.workflowAgentConcurrency,
      workflowsEnabled: settings.workflowsEnabled,
      timezone: settings.timezone,
      archiveRetention: settings.archiveRetention,
    },
    browser: settings.browser,
    webSearch: settings.webSearch,
    toolchain: settings.toolchain,
    delivery: settings.delivery,
    vcs: settings.vcs,
    promptEnhancer: settings.promptEnhancer,
    onboarding: settings.onboarding,
    autoMode: settings.autoMode,
  };
}

export function mergeOrgSettings(categories: OrgSettingsCategories): OrgSettings {
  return OrgSettingsSchema.parse({
    ...categories.general,
    browser: categories.browser,
    webSearch: categories.webSearch,
    toolchain: categories.toolchain,
    delivery: categories.delivery,
    vcs: categories.vcs,
    promptEnhancer: categories.promptEnhancer,
    onboarding: categories.onboarding,
    autoMode: categories.autoMode,
  });
}

export function applyOrgSettingsPatch(settings: OrgSettings, patch: OrgSettingsPatch): OrgSettings {
  const categories = splitOrgSettings(settings);
  return mergeOrgSettings({
    general: {
      defaultModelId: patch.defaultModelId ?? categories.general.defaultModelId,
      skillsSourceAutoLoad: patch.skillsSourceAutoLoad ?? categories.general.skillsSourceAutoLoad,
      skillsEnabled: patch.skillsEnabled ?? categories.general.skillsEnabled,
      skillsPolicy: patch.skillsPolicy ?? categories.general.skillsPolicy,
      maxConcurrentRuns:
        patch.maxConcurrentRuns === undefined
          ? categories.general.maxConcurrentRuns
          : patch.maxConcurrentRuns,
      orgDailyBudgetUsd:
        patch.orgDailyBudgetUsd === undefined
          ? categories.general.orgDailyBudgetUsd
          : patch.orgDailyBudgetUsd,
      workflowAgentConcurrency:
        patch.workflowAgentConcurrency === undefined
          ? categories.general.workflowAgentConcurrency
          : patch.workflowAgentConcurrency,
      workflowsEnabled:
        patch.workflowsEnabled === undefined
          ? categories.general.workflowsEnabled
          : patch.workflowsEnabled,
      timezone: patch.timezone ?? categories.general.timezone,
      archiveRetention:
        patch.archiveRetention === undefined
          ? categories.general.archiveRetention
          : { ...categories.general.archiveRetention, ...patch.archiveRetention },
    },
    browser: { ...categories.browser, ...patch.browser },
    webSearch: { ...categories.webSearch, ...patch.webSearch },
    toolchain: { ...categories.toolchain, ...patch.toolchain },
    delivery: { ...categories.delivery, ...patch.delivery },
    vcs: { ...categories.vcs, ...patch.vcs },
    promptEnhancer: { ...categories.promptEnhancer, ...patch.promptEnhancer },
    onboarding: { ...categories.onboarding, ...patch.onboarding },
    autoMode: { ...categories.autoMode, ...patch.autoMode },
  });
}

export const OrgSettingsCategoriesSchema = z.object({
  general: GeneralSettingsSchema,
  browser: BrowserSettingsSchema,
  webSearch: WebSearchSettingsSchema,
  toolchain: ToolchainSettingsSchema,
  delivery: DeliverySettingsSchema,
  vcs: VcsSettingsSchema,
  promptEnhancer: PromptEnhancerSettingsSchema,
  onboarding: OnboardingSettingsSchema,
  autoMode: AutoModeSettingsSchema.default(DEFAULT_AUTO_MODE_SETTINGS),
});
