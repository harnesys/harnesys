import { openFindInFilesDialog, openReplaceInFilesDialog } from '@/features/find-in-files';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { useShortcut } from '@/shared/services/shortcuts';
import { useFileSelectionStore } from './file-selection.store';

interface FindTarget {
  sourceId: string;
  dir?: string;
}

function resolveTarget(focusProjectId: string | null): FindTarget | null {
  const store = useFileSelectionStore.getState();
  const selected = store.filesActive && store.scopeWorktreeId === null;
  const sourceId = selected ? store.projectId : focusProjectId;
  if (!sourceId) {
    return null;
  }
  const dir = selected && store.projectId === sourceId ? store.selectedDirPath : null;
  return { sourceId, ...(dir ? { dir } : {}) };
}

export function useFindInFilesHotkey() {
  const { focus } = useStudioLocation();
  const focusProjectId = studioFocusProjectId(focus);
  useShortcut('files.find', () => {
    const target = resolveTarget(focusProjectId);
    if (!target) {
      return false;
    }
    void openFindInFilesDialog(target);
  });
  useShortcut('files.replace', () => {
    const target = resolveTarget(focusProjectId);
    if (!target) {
      return false;
    }
    void openReplaceInFilesDialog(target);
  });
}
