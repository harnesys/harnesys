import type { EvalSuiteVersion, EvalSuiteView } from '@harnesys/contracts';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  ConflictBanner,
  EditorErrorList,
  EditorServerError,
  RestoredDraftBanner,
} from './eval-suite-editor-banners';
import { useSuiteEditorController } from './eval-suite-editor-controller';
import { EvalSuiteEditorHeader } from './eval-suite-editor-header';
import {
  SuiteDraftCopyDialog,
  SuiteDraftPreviewDialog,
  SuiteEditorConfirmDialogs,
} from './eval-suite-editor-overlays';
import { SuiteBasicsEditor } from './suite-basics-editor';
import { SuiteCasesEditor } from './suite-cases-editor';
import { SuiteRequirementsEditor } from './suite-requirements-editor';
import { SuiteScoringEditor } from './suite-scoring-editor';
import { SuiteVersionHistory } from './suite-version-history';

export interface EvalSuiteEditorContext {
  suite: EvalSuiteView;
  version: EvalSuiteVersion;
}

export function EvalSuiteEditor({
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
  initial: EvalSuiteEditorContext | null;
  versions?: EvalSuiteVersion[];
  onCreated?: (suiteId: string) => void;
  onBack?: () => void;
  onDeleted?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const controller = useSuiteEditorController({
    orgId,
    suiteId,
    initial,
    versions,
    onCreated,
    onBack,
    onDeleted,
    onDirtyChange,
  });
  const {
    draft,
    setDraft,
    built,
    dirty,
    shownErrors,
    errorCounts,
    tabs,
    activeTab,
    setActiveTab,
    currentVersion,
    versionList,
    serverError,
    conflict,
    exporting,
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
    title,
    resetChanges,
    deleting,
    showRestoredNotice,
    setShowRestoredNotice,
    discardRestoredDraft,
    clearStorage,
  } = controller;

  const openDraftCopy = () => {
    if (!built.definition) {
      revealErrors();
      return;
    }
    setCopyDraftOpen(true);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="suite-editor">
      <EvalSuiteEditorHeader
        suiteId={suiteId}
        title={title}
        suite={initial?.suite ?? null}
        currentVersion={currentVersion}
        busy={busy}
        dirty={dirty}
        exporting={exporting}
        deleting={deleting}
        onBack={onBack}
        onSave={save}
        onExport={() => void handleExport()}
        onDownloadDraft={handleDownloadDraft}
        onPreview={handlePreview}
        onDelete={confirmDelete}
      />

      <div
        role="tablist"
        aria-label="Suite editor sections"
        className="flex shrink-0 flex-wrap items-center gap-1 border-b pb-2"
      >
        {tabs.map((tab) => {
          const count = errorCounts[tab.id] ?? 0;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                activeTab === tab.id
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
              )}
              onClick={() => {
                setActiveTab(tab.id);
                scrollRef.current?.scrollTo({ top: 0 });
              }}
            >
              {tab.label}
              {count > 0 ? (
                <Badge variant="outline" className="border-destructive/40 text-destructive">
                  {count}
                </Badge>
              ) : null}
            </button>
          );
        })}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="flex flex-col gap-4 pb-1">
          {showRestoredNotice ? (
            <RestoredDraftBanner
              onDiscard={discardRestoredDraft}
              onDismiss={() => setShowRestoredNotice(false)}
            />
          ) : null}
          {conflict ? (
            <ConflictBanner
              reloading={reloading}
              busy={busy}
              onReload={requestReloadLatest}
              onSaveCopy={openDraftCopy}
              onDownloadDraft={handleDownloadDraft}
            />
          ) : null}
          <EditorServerError message={serverError} />
          <EditorErrorList messages={shownErrors} onSelect={navigateToError} />

          {activeTab === 'basics' ? <SuiteBasicsEditor draft={draft} onChange={setDraft} /> : null}
          {activeTab === 'scoring' ? (
            <SuiteScoringEditor orgId={orgId} draft={draft} onChange={setDraft} />
          ) : null}
          {activeTab === 'requirements' ? (
            <SuiteRequirementsEditor orgId={orgId} draft={draft} onChange={setDraft} />
          ) : null}
          {activeTab === 'cases' ? (
            <SuiteCasesEditor
              cases={draft.cases}
              sourceKind={initial?.suite.sourceKind ?? 'custom'}
              focusCaseIndex={caseFocus?.index ?? null}
              focusCaseNonce={caseFocus?.nonce}
              onChange={(cases) => setDraft((current) => ({ ...current, cases }))}
            />
          ) : null}
          {activeTab === 'history' && suiteId ? (
            <SuiteVersionHistory
              orgId={orgId}
              suiteId={suiteId}
              versions={versionList}
              currentVersion={currentVersion}
              onRestore={requestRestore}
            />
          ) : null}

          {activeTab !== 'history' ? (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !dirty}
                onClick={resetChanges}
              >
                Reset changes
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <SuiteEditorConfirmDialogs
        confirmReloadOpen={confirmReloadOpen}
        onConfirmReloadOpenChange={setConfirmReloadOpen}
        onConfirmReload={() => void applyReloadLatest()}
        pendingRestore={pendingRestore}
        onPendingRestoreChange={setPendingRestore}
        onConfirmRestore={applyRestore}
      />
      <SuiteDraftPreviewDialog
        definition={previewDefinition}
        onClose={() => setPreviewDefinition(null)}
      />
      {copyDraftOpen ? (
        <SuiteDraftCopyDialog
          orgId={orgId}
          artifact={built.definition}
          description={draft.description}
          sourceName={draft.name || initial?.suite.name || 'suite'}
          onClose={() => setCopyDraftOpen(false)}
          onCreated={(createdId) => {
            setCopyDraftOpen(false);
            clearStorage();
            onDirtyChange?.(false);
            onCreated?.(createdId);
          }}
        />
      ) : null}
    </div>
  );
}
