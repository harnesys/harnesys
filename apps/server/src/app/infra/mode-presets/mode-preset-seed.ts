import type { OrgExecutor } from '../org-sqlite/org-executor.ts';

/**
 * Removes legacy built-in mode presets seeded by older releases.
 * Built-in presets are no longer shipped; user-created presets are kept.
 */
export async function purgeLegacyBuiltinModePresets(input: {
  orgId: string;
  executor: OrgExecutor;
}): Promise<void> {
  await input.executor
    .deleteFrom('mode_presets')
    .where('org_id', '=', input.orgId)
    .where('builtin', '=', 1)
    .execute();
}
