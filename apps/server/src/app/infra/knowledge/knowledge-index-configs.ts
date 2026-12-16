import type { KnowledgeSourceIndexConfig } from '@harnesys/studio-shared';
import { sourceIndexingEnabledOf } from '../../domain/knowledge/index-state-summary.ts';
import type { OrgExecutor } from './knowledge-index-settings.ts';

interface SourceConfigDraft {
  entireSource: boolean;
  watchEnabled: boolean;
  enabledRoots: number;
}

export async function listSourceIndexConfigs(
  executor: OrgExecutor,
  orgId: string,
): Promise<KnowledgeSourceIndexConfig[]> {
  const settingsRows = await executor
    .selectFrom('knowledge_settings')
    .select(['source_id', 'entire_source', 'watch_enabled'])
    .where('org_id', '=', orgId)
    .execute();
  const rootRows = await executor
    .selectFrom('knowledge_roots')
    .select(['source_id', 'enabled'])
    .where('org_id', '=', orgId)
    .execute();
  const bySource = new Map<string, SourceConfigDraft>();
  const draftOf = (sourceId: string): SourceConfigDraft => {
    let draft = bySource.get(sourceId);
    if (!draft) {
      draft = { entireSource: false, watchEnabled: false, enabledRoots: 0 };
      bySource.set(sourceId, draft);
    }
    return draft;
  };
  for (const row of settingsRows) {
    const draft = draftOf(row.source_id);
    draft.entireSource = Boolean(row.entire_source);
    draft.watchEnabled = Boolean(row.watch_enabled);
  }
  for (const row of rootRows) {
    if (row.enabled) {
      draftOf(row.source_id).enabledRoots += 1;
    }
  }
  return [...bySource.entries()]
    .map(([sourceId, draft]) => ({
      sourceId,
      indexingEnabled: sourceIndexingEnabledOf(draft),
      watchEnabled: draft.watchEnabled,
    }))
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
}
