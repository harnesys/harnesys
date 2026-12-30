import type { Generated } from 'kysely';

export interface OrgSettingsTable {
  org_id: string;
  general: Generated<string>;
  browser: Generated<string>;
  web_search: Generated<string>;
  toolchain: Generated<string>;
  delivery: Generated<string>;
  vcs: Generated<string>;
  prompt_enhancer: Generated<string>;
  onboarding: Generated<string>;
  auto_mode: Generated<string>;
  content_guard: Generated<string>;
  updated_at: string;
}
