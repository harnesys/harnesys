import type { EvalSuiteVersion, EvalSuiteView } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { evalSuiteQuery, exportEvalSuite } from '@/shared/api/eval-lab';
import { downloadJson } from '@/shared/lib/download-json';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { toast } from '@/shared/ui/toast';
import { isSuiteConflictError, suiteExportFileName } from '../model/suite-artifact';
import { buildSuiteDefinition } from '../model/suite-draft';
import { draftFromDefinition, emptySuiteDraft } from '../model/suite-draft-factories';
import type { EditableSuiteDraft } from '../model/suite-draft-types';
import {
  useCreateEvalSuite,
  useCreateEvalSuiteVersion,
  useDeleteEvalSuite,
} from '../model/use-eval-suites';
import { EvalSuiteEditorHeader } from './eval-suite-editor-header';
import { SuiteCasesEditor } from './suite-cases-editor';
import { SuiteSettingsEditor } from './suite-settings-editor';

export interface EvalSuiteEditorContext {
  suite: EvalSuiteView;
  version: EvalSuiteVersion;
}

function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) {
    return null;
  }
  return (
    <Card className="border-destructive/30" data-testid="suite-editor-errors">
      <CardContent className="flex flex-col gap-1">
        <p className="font-medium text-destructive text-sm">Fix these issues before saving:</p>
        <ul className="list-inside list-disc text-destructive text-xs">
          {errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function EvalSuiteEditor({
  orgId,
  suiteId,
  initial,
  onCreated,
  onBack,
  onDeleted,
}: {
  orgId: string;
  suiteId: string | null;
  initial: EvalSuiteEditorContext | null;
  onCreated?: (suiteId: string) => void;
  onBack?: () => void;
  onDeleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const createSuite = useCreateEvalSuite(orgId);
  const createVersion = useCreateEvalSuiteVersion(orgId, suiteId ?? '');
  const deleteSuite = useDeleteEvalSuite(orgId);
  const [draft, setDraft] = useState<EditableSuiteDraft>(() =>
    initial ? draftFromDefinition(initial.version.definition) : emptySuiteDraft(),
  );
  const [currentVersion, setCurrentVersion] = useState<EvalSuiteVersion | null>(
    initial?.version ?? null,
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reloading, setReloading] = useState(false);
  const busy = createSuite.isPending || createVersion.isPending;

  const save = () => {
    setServerError(null);
    setConflict(false);
    const built = buildSuiteDefinition(draft);
    if (!built.definition) {
      setErrors(built.errors);
      return;
    }
    setErrors([]);
    if (!suiteId) {
      createSuite.mutate(
        {
          name: draft.name.trim(),
          description: draft.description,
          definition: built.definition,
        },
        {
          onSuccess: (created) => {
            toast.add({
              title: 'Suite created',
              description: `${created.name} · v${created.latestVersion}`,
            });
            onCreated?.(created.id);
          },
          onError: (caught: unknown) => {
            setServerError(caught instanceof Error ? caught.message : 'Could not create suite');
          },
        },
      );
      return;
    }
    const baseVersion = currentVersion?.version ?? initial?.version.version ?? 1;
    createVersion.mutate(
      { baseVersion, definition: built.definition },
      {
        onSuccess: (version) => {
          setCurrentVersion(version);
          setConflict(false);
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
          setServerError(caught instanceof Error ? caught.message : 'Could not save version');
        },
      },
    );
  };

  const reloadLatest = async () => {
    if (!suiteId) {
      return;
    }
    setReloading(true);
    setServerError(null);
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
      setDraft(draftFromDefinition(latest.definition));
      setCurrentVersion(latest);
      setErrors([]);
      setConflict(false);
      toast.add({
        title: 'Loaded latest version',
        description: `Version ${latest.version}`,
      });
    } catch (caught) {
      setServerError(
        caught instanceof Error ? caught.message : 'Could not reload the latest suite version',
      );
    } finally {
      setReloading(false);
    }
  };

  const handleExport = async () => {
    if (!suiteId || !currentVersion) {
      return;
    }
    setExporting(true);
    setServerError(null);
    try {
      const artifact = await exportEvalSuite(orgId, suiteId);
      downloadJson(
        suiteExportFileName(currentVersion.definition.name, currentVersion.version),
        artifact,
      );
    } catch (caught) {
      setServerError(caught instanceof Error ? caught.message : 'Could not export suite');
    } finally {
      setExporting(false);
    }
  };

  const confirmDelete = () => {
    if (!suiteId) {
      return;
    }
    deleteSuite.mutate(suiteId, {
      onSuccess: () => {
        toast.add({ title: 'Suite deleted' });
        onDeleted?.();
        onBack?.();
      },
      onError: (caught: unknown) => {
        setServerError(caught instanceof Error ? caught.message : 'Could not delete suite');
      },
    });
  };

  const title = draft.name.trim() || initial?.suite.name || 'New suite';

  return (
    <div className="flex flex-col gap-5">
      <EvalSuiteEditorHeader
        suiteId={suiteId}
        title={title}
        suite={initial?.suite ?? null}
        currentVersion={currentVersion}
        busy={busy}
        exporting={exporting}
        deleting={deleteSuite.isPending}
        onBack={onBack}
        onSave={save}
        onExport={() => void handleExport()}
        onDelete={confirmDelete}
      />

      {conflict ? (
        <Card
          className="border-status-warn/40 bg-status-warn/10"
          data-testid="suite-conflict-banner"
        >
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-status-warn">
              Version conflict: a newer version of this suite exists (optimistic baseVersion was
              rejected). Reload the latest version, then reapply your changes and save.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reloading}
              onClick={() => void reloadLatest()}
            >
              {reloading ? 'Reloading…' : 'Reload latest version'}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {serverError ? (
        <Card className="border-destructive/30">
          <CardContent>
            <p className="text-destructive text-sm" role="alert">
              {serverError}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <ErrorList errors={errors} />
      <SuiteSettingsEditor draft={draft} onChange={setDraft} />
      <SuiteCasesEditor
        cases={draft.cases}
        onChange={(cases) => setDraft((current) => ({ ...current, cases }))}
      />

      <div className="flex flex-wrap items-center justify-end gap-2 pb-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() =>
            setDraft(
              currentVersion ? draftFromDefinition(currentVersion.definition) : emptySuiteDraft(),
            )
          }
        >
          Reset changes
        </Button>
      </div>
    </div>
  );
}
