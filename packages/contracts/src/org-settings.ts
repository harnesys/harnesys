import { z } from 'zod';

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

export const WEB_SEARCH_PROVIDER_NAMES = ['duckduckgo', 'searxng'] as const;
export const WebSearchProviderSchema = z.enum(WEB_SEARCH_PROVIDER_NAMES);
export type WebSearchProvider = z.infer<typeof WebSearchProviderSchema>;

export const WEB_SEARCH_MAX_RESULTS_MIN = 1;
export const WEB_SEARCH_MAX_RESULTS_MAX = 20;
export const WEB_SEARCH_MAX_RESULTS_DEFAULT = 8;
export const DEFAULT_SEARXNG_URL = 'http://localhost:8888';

export const WebSearchSettingsSchema = z.object({
  provider: WebSearchProviderSchema.default('duckduckgo'),
  searxngUrl: z.string().default(''),
  maxResults: z
    .number()
    .int()
    .min(WEB_SEARCH_MAX_RESULTS_MIN)
    .max(WEB_SEARCH_MAX_RESULTS_MAX)
    .default(WEB_SEARCH_MAX_RESULTS_DEFAULT),
});
export type WebSearchSettings = z.infer<typeof WebSearchSettingsSchema>;

export const DEFAULT_WEB_SEARCH_SETTINGS: WebSearchSettings = WebSearchSettingsSchema.parse({});

export const ToolchainModeSchema = z.enum(['auto', 'custom']);
export type ToolchainMode = z.infer<typeof ToolchainModeSchema>;

export const ToolchainSettingsSchema = z.object({
  mode: ToolchainModeSchema.default('auto'),
  shell: z.string().default('auto'),
  node: z.string().default('auto'),
  python: z.string().default('auto'),
  rust: z.string().default('auto'),
  go: z.string().default('auto'),
  extraPathDirs: z.array(z.string()).default([]),
  commandOverrides: z.record(z.string(), z.string()).default({}),
});
export type ToolchainSettings = z.infer<typeof ToolchainSettingsSchema>;

export const LIVE_FLUSH_MS_MIN = 50;
export const LIVE_FLUSH_MS_MAX = 2000;
export const LIVE_FLUSH_MS_DEFAULT = 100;
export const JOURNAL_BATCH_MIN = 1;
export const JOURNAL_BATCH_MAX = 64;
export const JOURNAL_BATCH_DEFAULT = 16;

export const DeliverySettingsSchema = z.object({
  liveFlushMs: z
    .number()
    .int()
    .min(LIVE_FLUSH_MS_MIN)
    .max(LIVE_FLUSH_MS_MAX)
    .default(LIVE_FLUSH_MS_DEFAULT),
  journalBatch: z
    .number()
    .int()
    .min(JOURNAL_BATCH_MIN)
    .max(JOURNAL_BATCH_MAX)
    .default(JOURNAL_BATCH_DEFAULT),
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

export const VcsSettingsSchema = z.object({
  commitModelId: z.string().default(''),
  commitInstructions: z.string().max(COMMIT_INSTRUCTIONS_MAX).default(DEFAULT_COMMIT_INSTRUCTIONS),
});
export type VcsSettings = z.infer<typeof VcsSettingsSchema>;

export const DEFAULT_VCS_SETTINGS: VcsSettings = VcsSettingsSchema.parse({});

export const OnboardingSettingsSchema = z.object({
  starterBoardSeeded: z.boolean().default(false),
});
export type OnboardingSettings = z.infer<typeof OnboardingSettingsSchema>;

export const DEFAULT_ONBOARDING_SETTINGS: OnboardingSettings = OnboardingSettingsSchema.parse({});

export const BrowserSettingsSchema = z.object({
  defaultEngine: BrowserDefaultEngineSchema.default('auto'),
});
export type BrowserSettings = z.infer<typeof BrowserSettingsSchema>;

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = BrowserSettingsSchema.parse({});

export const GeneralSettingsSchema = z.object({
  /** Model id used only to seed graph nodes when creating agents; never read at runtime. */
  defaultModelId: z.string().default(''),
  skillsSourceAutoLoad: z.boolean().default(true),
  timezone: z.string().refine(isIanaTimeZone, { message: 'unknown timezone' }).default('UTC'),
});
export type GeneralSettings = z.infer<typeof GeneralSettingsSchema>;

export const OrgSettingsSchema = z.object({
  ...GeneralSettingsSchema.shape,
  browser: BrowserSettingsSchema.default(DEFAULT_BROWSER_SETTINGS),
  webSearch: WebSearchSettingsSchema.default(DEFAULT_WEB_SEARCH_SETTINGS),
  toolchain: ToolchainSettingsSchema.default(ToolchainSettingsSchema.parse({})),
  delivery: DeliverySettingsSchema.default(DELIVERY_DEFAULTS),
  vcs: VcsSettingsSchema.default(DEFAULT_VCS_SETTINGS),
  onboarding: OnboardingSettingsSchema.default(DEFAULT_ONBOARDING_SETTINGS),
});
export type OrgSettings = z.infer<typeof OrgSettingsSchema>;

export const OrgSettingsPatchSchema = OrgSettingsSchema.partial();
export type OrgSettingsPatch = z.infer<typeof OrgSettingsPatchSchema>;

export interface OrgSettingsCategories {
  general: GeneralSettings;
  browser: BrowserSettings;
  webSearch: WebSearchSettings;
  toolchain: ToolchainSettings;
  delivery: DeliverySettings;
  vcs: VcsSettings;
  onboarding: OnboardingSettings;
}

export function splitOrgSettings(settings: OrgSettings): OrgSettingsCategories {
  return {
    general: {
      defaultModelId: settings.defaultModelId,
      skillsSourceAutoLoad: settings.skillsSourceAutoLoad,
      timezone: settings.timezone,
    },
    browser: settings.browser,
    webSearch: settings.webSearch,
    toolchain: settings.toolchain,
    delivery: settings.delivery,
    vcs: settings.vcs,
    onboarding: settings.onboarding,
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
    onboarding: categories.onboarding,
  });
}

export const OrgSettingsCategoriesSchema = z.object({
  general: GeneralSettingsSchema,
  browser: BrowserSettingsSchema,
  webSearch: WebSearchSettingsSchema,
  toolchain: ToolchainSettingsSchema,
  delivery: DeliverySettingsSchema,
  vcs: VcsSettingsSchema,
  onboarding: OnboardingSettingsSchema,
});
