import type { EvalSuiteDefinition, EvalSuiteVersion } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { evalSuiteQuery } from '@/shared/api/eval-lab';
import { toast } from '@/shared/ui/toast';
import { isSuiteConflictError, suiteErrorMessage } from '../model/suite-artifact';
import { buildSuiteDefinition } from '../model/suite-draft';
import { draftFromDefinition, emptySuiteDraft } from '../model/suite-draft-factories';
import { useCreateEvalSuite, useCreateEvalSuiteVersion } from '../model/use-eval-suites';
import {
  countIssuesByTab,
  type EditorTab,
  editorTabs,
  fingerprintDraft,
  locateError,
  type SuiteEditorInitial,
} from './eval-suite-editor-model';
import { useSuiteDraftPersistence } from './use-suite-draft-persistence';
import { useSuiteEditorActions } from './use-suite-editor-actions';

export function useSuiteEditorController({
  orgId,
  suiteId,
  initial,
  versions,
  onCreated,
  onBack,
  onDeleted,
  onDirtyChange,
}: {
  orgId: string;
  suiteId: string | null;
  initial: SuiteEditorInitial | null;
  versions?: EvalSuiteVersion[];
  onCreated?: (suiteId: string) => void;
  onBack?: () => void;
  onDeleted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const createSuite = useCreateEvalSuite(orgId);
  const createVersion = useCreateEvalSuiteVersion(orgId, suiteId ?? '');
  const initialDraft = useMemo(
    () => (initial ? draftFromDefinition(initial.version.definition) : emptySuiteDraft()),
    [initial],
  );
  const {
    draft,
    setDraft,
    baselineDraft,
    setBaselineDraft,
    dirty,
    showRestoredNotice,
    setShowRestoredNotice,
    discardRestoredDraft,
    clearStorage,
  } = useSuiteDraftPersistence({ orgId, suiteId, initialDraft });
  const [currentVersion, setCurrentVersion] = useState<EvalSuiteVersion | null>(
    initial?.version ?? null,
  );
  const [activeTab, setActiveTab] = useState<EditorTab>('basics');
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [caseFocus, setCaseFocus] = useState<{ index: number; nonce: number } | null>(null);
  const [confirmReloadOpen, setConfirmReloadOpen] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<EvalSuiteVersion | null>(null);
  const [previewDefinition, setPreviewDefinition] = useState<EvalSuiteDefinition | null>(null);
  const [copyDraftOpen, setCopyDraftOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const busy = createSuite.isPending || createVersion.isPending;
  const built = useMemo(() => buildSuiteDefinition(draft), [draft]);
  const shownErrors = validationAttempted ? built.errors : [];
  const errorCounts = useMemo(() => countIssuesByTab(shownErrors), [shownErrors]);
  const tabs = editorTabs(draft, Boolean(suiteId));

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const navigateToError = (message: string) => {
    const target = locateError(message);
    setActiveTab(target.tab);
    if (target.tab === 'cases' && target.caseIndex !== undefined) {
      setCaseFocus((current) => ({
        index: target.caseIndex ?? 0,
        nonce: (current?.nonce ?? 0) + 1,
      }));
    }
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const revealErrors = () => {
    setValidationAttempted(true);
    const first = built.errors[0];
    if (first) {
      navigateToError(first);
    }
  };

  const { exporting, deleting, handleExport, handleDownloadDraft, handlePreview, confirmDelete } =
    useSuiteEditorActions({
      orgId,
      suiteId,
      initial,
      builtDefinition: built.definition,
      currentVersion,
      clearStorage,
      setServerError,
      revealErrors,
      setPreviewDefinition,
      onDirtyChange,
      onBack,
      onDeleted,
    });

  const save = () => {
    setServerError(null);
    setValidationAttempted(true);
    if (!built.definition) {
      setConflict(false);
      revealErrors();
      return;
    }
    const definition = built.definition;
    const draftAtSave = draft;
    if (!suiteId) {
      createSuite.mutate(
        { name: draft.name.trim(), description: draft.description, definition },
        {
          onSuccess: (created) => {
            toast.add({
              title: 'Suite created',
              description: `${created.name} · v${created.latestVersion}`,
            });
            clearStorage();
            setShowRestoredNotice(false);
            onDirtyChange?.(false);
            onCreated?.(created.id);
          },
          onError: (caught: unknown) => {
            setServerError(suiteErrorMessage(caught, 'Could not create suite'));
          },
        },
      );
      return;
    }
    const baseVersion = currentVersion?.version ?? initial?.version.version ?? 1;
    createVersion.mutate(
      { baseVersion, definition },
      {
        onSuccess: (version) => {
          setCurrentVersion(version);
          setBaselineDraft(draftAtSave);
          setValidationAttempted(false);
          setConflict(false);
          setShowRestoredNotice(false);
          if (fingerprintDraft(draftAtSave) === fingerprintDraft(draft)) {
            clearStorage();
          }
          toast.add({
            title: 'New suite version saved',
            description: `${version.definition.name} · v${version.version}`,
          });
        },
        onError: (caught: unknown) => {
          if (isSuiteConflictError(caught)) {
            setConflict(true);
            return;
          }
          setServerError(suiteErrorMessage(caught, 'Could not save version'));
        },
      },
    );
  };

  const applyReloadLatest = async () => {
    if (!suiteId) {
      return;
    }
    setReloading(true);
    setServerError(null);
    setConfirmReloadOpen(false);
    try {
      const fresh = await queryClient.fetchQuery({
        ...evalSuiteQuery(orgId, suiteId),
        staleTime: 0,
      });
      const latest = fresh.versions.at(-1);
      if (!latest) {
        setServerError('The suite has no versions to reload.');
        return;
      }
      const nextDraft = draftFromDefinition(latest.definition);
      setDraft(nextDraft);
      setBaselineDraft(nextDraft);
      setCurrentVersion(latest);
      setValidationAttempted(false);
      setConflict(false);
      setCaseFocus(null);
      setShowRestoredNotice(false);
      clearStorage();
      toast.add({ title: 'Loaded latest version', description: `Version ${latest.version}` });
    } catch (caught) {
      setServerError(suiteErrorMessage(caught, 'Could not reload the latest suite version'));
    } finally {
      setReloading(false);
    }
  };

  const requestReloadLatest = () => {
    if (dirty) {
      setConfirmReloadOpen(true);
      return;
    }
    void applyReloadLatest();
  };

  const applyRestore = (version: EvalSuiteVersion) => {
    setDraft(draftFromDefinition(version.definition));
    setCaseFocus(null);
    setValidationAttempted(false);
    setActiveTab('basics');
    setPendingRestore(null);
    setShowRestoredNotice(false);
    toast.add({
      title: `Loaded version ${version.version} into draft`,
      description: 'Save to publish it as a new version.',
    });
  };

  const requestRestore = (version: EvalSuiteVersion) => {
    if (dirty) {
      setPendingRestore(version);
      return;
    }
    applyRestore(version);
  };

  const resetChanges = () => {
    setDraft(baselineDraft);
    setValidationAttempted(false);
    setCaseFocus(null);
    setShowRestoredNotice(false);
    clearStorage();
  };

  const discardRestored = () => {
    discardRestoredDraft();
    setValidationAttempted(false);
    setCaseFocus(null);
  };

  return {
    draft,
    setDraft,
    baselineDraft,
    built,
    dirty,
    shownErrors,
    errorCounts,
    tabs,
    activeTab,
    setActiveTab,
    currentVersion,
    versionList: versions ?? (currentVersion ? [currentVersion] : []),
    serverError,
    conflict,
    exporting,
    deleting,
    reloading,
    busy,
    caseFocus,
    scrollRef,
    navigateToError,
    revealErrors,
    save,
    requestReloadLatest,
    confirmReloadOpen,
    setConfirmReloadOpen,
    applyReloadLatest,
    pendingRestore,
    setPendingRestore,
    applyRestore,
    requestRestore,
    handleExport,
    handleDownloadDraft,
    handlePreview,
    confirmDelete,
    previewDefinition,
    setPreviewDefinition,
    copyDraftOpen,
    setCopyDraftOpen,
    title: draft.name.trim() || initial?.suite.name || 'New suite',
    resetChanges,
    showRestoredNotice,
    setShowRestoredNotice,
    discardRestoredDraft: discardRestored,
    clearStorage,
  };
}
