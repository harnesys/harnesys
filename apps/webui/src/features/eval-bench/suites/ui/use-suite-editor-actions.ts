import type { EvalSuiteArtifact, EvalSuiteDefinition, EvalSuiteVersion } from '@harnesys/contracts';
import { useState } from 'react';
import { exportEvalSuite } from '@/shared/api/eval-lab';
import { downloadJson } from '@/shared/lib/download-json';
import { toast } from '@/shared/ui/toast';
import { suiteErrorMessage, suiteExportFileName } from '../model/suite-artifact';
import { useDeleteEvalSuite } from '../model/use-eval-suites';
import type { SuiteEditorInitial } from './eval-suite-editor-model';

export function useSuiteEditorActions({
  orgId,
  suiteId,
  initial,
  builtDefinition,
  currentVersion,
  clearStorage,
  setServerError,
  revealErrors,
  setPreviewDefinition,
  onDirtyChange,
  onBack,
  onDeleted,
}: {
  orgId: string;
  suiteId: string | null;
  initial: SuiteEditorInitial | null;
  builtDefinition: EvalSuiteDefinition | null;
  currentVersion: EvalSuiteVersion | null;
  clearStorage: () => void;
  setServerError: (message: string | null) => void;
  revealErrors: () => void;
  setPreviewDefinition: (definition: EvalSuiteDefinition | null) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onBack?: () => void;
  onDeleted?: () => void;
}) {
  const deleteSuite = useDeleteEvalSuite(orgId);
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    if (!suiteId) {
      return;
    }
    setExporting(true);
    setServerError(null);
    try {
      const artifact = await exportEvalSuite(orgId, suiteId);
      downloadJson(
        suiteExportFileName(
          artifact.definition.name,
          currentVersion?.version ?? initial?.version.version ?? 1,
        ),
        artifact,
      );
    } catch (caught) {
      setServerError(suiteErrorMessage(caught, 'Could not export suite'));
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadDraft = () => {
    if (!builtDefinition) {
      revealErrors();
      return;
    }
    const artifact: EvalSuiteArtifact = {
      schemaVersion: 1,
      kind: 'harnesys.eval-suite',
      source: {
        kind: initial?.suite.sourceKind ?? 'custom',
        exportedAt: new Date().toISOString(),
      },
      definition: builtDefinition,
    };
    const baseName = suiteExportFileName(
      builtDefinition.name || 'suite',
      currentVersion?.version ?? 1,
    );
    downloadJson(baseName.replace(/\.json$/, '-draft.json'), artifact);
  };

  const handlePreview = () => {
    if (!builtDefinition) {
      revealErrors();
      return;
    }
    setPreviewDefinition(builtDefinition);
  };

  const confirmDelete = () => {
    if (!suiteId) {
      return;
    }
    deleteSuite.mutate(suiteId, {
      onSuccess: () => {
        clearStorage();
        toast.add({ title: 'Suite deleted' });
        onDirtyChange?.(false);
        if (onDeleted) {
          onDeleted();
        } else {
          onBack?.();
        }
      },
      onError: (caught: unknown) => {
        setServerError(suiteErrorMessage(caught, 'Could not delete suite'));
      },
    });
  };

  return {
    exporting,
    deleting: deleteSuite.isPending,
    handleExport,
    handleDownloadDraft,
    handlePreview,
    confirmDelete,
  };
}
