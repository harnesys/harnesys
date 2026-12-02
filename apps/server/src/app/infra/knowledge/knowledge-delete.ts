import type { OrgExecutor } from './knowledge-index-settings.ts';

export async function deleteKnowledgeForSource(
  executor: OrgExecutor,
  orgId: string,
  sourceId: string,
): Promise<void> {
  await executor
    .deleteFrom('knowledge_chunks')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  await executor
    .deleteFrom('knowledge_files')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  await executor
    .deleteFrom('knowledge_roots')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  await executor
    .deleteFrom('knowledge_settings')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
  await executor
    .deleteFrom('knowledge_index_state')
    .where('org_id', '=', orgId)
    .where('source_id', '=', sourceId)
    .execute();
}
