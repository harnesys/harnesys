import type { KnowledgeSearchHit } from '@harnesys/studio-shared';
import { useOpenFile } from '@/features/ide';

export function useOpenSemanticHit() {
  const openFile = useOpenFile();
  return (hit: KnowledgeSearchHit) => {
    if (!hit.uri) {
      return;
    }
    openFile({ source: 'project', projectId: hit.sourceId, path: hit.uri });
  };
}
