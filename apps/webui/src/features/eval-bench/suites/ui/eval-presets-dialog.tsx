import type { EvalPresetView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { FileUpIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { evalPresetsQuery } from '@/shared/api/eval-lab';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { EvalForkPresetDialog } from './eval-fork-preset-dialog';
import { EvalPresetCard } from './eval-preset-card';
import { EvalSuiteImportDialog } from './eval-suite-import-dialog';

export function EvalPresetsDialog({
  orgId,
  onClose,
  onOpenSuite,
}: {
  orgId: string;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
}) {
  const presetsQuery = useQuery(evalPresetsQuery(orgId));
  const [forkPreset, setForkPreset] = useState<EvalPresetView | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const presets = presetsQuery.data?.items ?? [];

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
      >
        <DialogContent
          className="flex max-h-[88vh] flex-col sm:max-w-5xl"
          data-testid="eval-presets-dialog"
        >
          <DialogHeader>
            <DialogTitle>Eval presets</DialogTitle>
            <DialogDescription>
              Bundled read-only suites shipped with the app. Inspect cases, fork one into a custom
              suite to edit it, or import a suite artifact.
            </DialogDescription>
          </DialogHeader>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              title="Refresh presets"
              aria-label="Refresh presets"
              disabled={presetsQuery.isFetching}
              onClick={() => void presetsQuery.refetch()}
            >
              <RefreshCwIcon className={presetsQuery.isFetching ? 'animate-spin' : undefined} />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <FileUpIcon />
              Import JSON
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {presetsQuery.isPending ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Spinner className="size-5" />
              </div>
            ) : null}
            {presetsQuery.isError ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                <p className="text-destructive text-sm" role="alert">
                  Could not load presets: {presetsQuery.error.message}
                </p>
                <Button variant="outline" size="sm" onClick={() => void presetsQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : null}
            {presetsQuery.isSuccess && presets.length === 0 ? (
              <p className="rounded-lg border p-3 text-muted-foreground text-sm">
                No bundled presets are available from the server.
              </p>
            ) : null}
            {presets.length > 0 ? (
              <div className="grid gap-4 xl:grid-cols-2" data-testid="eval-preset-list">
                {presets.map((preset) => (
                  <EvalPresetCard key={preset.key} preset={preset} onFork={setForkPreset} />
                ))}
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      {forkPreset ? (
        <EvalForkPresetDialog
          key={forkPreset.key}
          orgId={orgId}
          preset={forkPreset}
          onClose={() => setForkPreset(null)}
          onOpenSuite={(suiteId) => {
            setForkPreset(null);
            onOpenSuite(suiteId);
          }}
        />
      ) : null}
      {importOpen ? (
        <EvalSuiteImportDialog
          orgId={orgId}
          onClose={() => setImportOpen(false)}
          onOpenSuite={(suiteId) => {
            setImportOpen(false);
            onOpenSuite(suiteId);
          }}
        />
      ) : null}
    </>
  );
}
