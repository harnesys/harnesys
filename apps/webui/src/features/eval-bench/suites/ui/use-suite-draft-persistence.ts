import { useEffect, useState } from 'react';
import {
  clearStoredSuiteDraft,
  loadStoredSuiteDraft,
  saveStoredSuiteDraft,
  suiteDraftStorageKey,
} from '../model/suite-draft-storage';
import type { EditableSuiteDraft } from '../model/suite-draft-types';
import { fingerprintDraft } from './eval-suite-editor-model';

export function useSuiteDraftPersistence({
  orgId,
  suiteId,
  initialDraft,
}: {
  orgId: string;
  suiteId: string | null;
  initialDraft: EditableSuiteDraft;
}) {
  const storageKey = suiteDraftStorageKey(orgId, suiteId);
  const [storedDraft] = useState<EditableSuiteDraft | null>(() => {
    const stored = loadStoredSuiteDraft(storageKey);
    if (!stored) {
      return null;
    }
    return fingerprintDraft(stored) !== fingerprintDraft(initialDraft) ? stored : null;
  });
  const [draft, setDraft] = useState<EditableSuiteDraft>(() => storedDraft ?? initialDraft);
  const [baselineDraft, setBaselineDraft] = useState<EditableSuiteDraft>(initialDraft);
  const [showRestoredNotice, setShowRestoredNotice] = useState(storedDraft !== null);
  const dirty = fingerprintDraft(draft) !== fingerprintDraft(baselineDraft);

  useEffect(() => {
    if (dirty) {
      saveStoredSuiteDraft(storageKey, draft);
    } else {
      clearStoredSuiteDraft(storageKey);
    }
  }, [dirty, draft, storageKey]);

  const clearStorage = () => clearStoredSuiteDraft(storageKey);

  const discardRestoredDraft = () => {
    setDraft(baselineDraft);
    setShowRestoredNotice(false);
    clearStoredSuiteDraft(storageKey);
  };

  return {
    draft,
    setDraft,
    baselineDraft,
    setBaselineDraft,
    dirty,
    showRestoredNotice,
    setShowRestoredNotice,
    discardRestoredDraft,
    clearStorage,
  };
}
