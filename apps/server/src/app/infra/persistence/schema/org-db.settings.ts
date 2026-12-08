import type { Generated } from 'kysely';

export interface OrgSettingsTable {
  org_id: string;
  general: Generated<string>;
  browser: Generated<string>;
  web_search: Generated<string>;
  toolchain: Generated<string>;
  delivery: Generated<string>;
  vcs: Generated<string>;
  onboarding: Generated<string>;
  updated_at: string;
}
