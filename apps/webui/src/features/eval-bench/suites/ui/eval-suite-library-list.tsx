import type { EvalPresetView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { FileUpIcon, PlusIcon, RefreshCwIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { evalPresetsQuery, evalSuitesQuery } from '@/shared/api/eval-lab';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { EvalForkPresetDialog } from './eval-fork-preset-dialog';
import { EvalSuiteImportDialog } from './eval-suite-import-dialog';
import type { EvalSuiteLibraryTab } from './eval-suite-library-dialog';
import { EvalSuitePresetBrowser } from './eval-suite-preset-browser';
import { EvalSuiteSummaryList } from './eval-suite-summary-list';

export function EvalSuiteLibraryList({
  orgId,
  tab,
  onTabChange,
  onClose,
  onOpenSuite,
}: {
  orgId: string;
  tab: EvalSuiteLibraryTab;
  onTabChange: (tab: EvalSuiteLibraryTab) => void;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
}) {
  const presetsQuery = useQuery(evalPresetsQuery(orgId));
  const suitesQuery = useQuery(evalSuitesQuery(orgId));
  const [search, setSearch] = useState('');
  const [forkPreset, setForkPreset] = useState<EvalPresetView | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const presets = presetsQuery.data?.items ?? [];
  const suites = suitesQuery.data?.items ?? [];
  const activeQuery = tab === 'presets' ? presetsQuery : suitesQuery;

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
          className="flex h-[88vh] max-h-[88vh] flex-col gap-4 p-5 sm:max-w-6xl"
          data-testid="eval-suite-library-dialog"
        >
          <DialogHeader className="pr-10">
            <DialogTitle>Eval suites</DialogTitle>
            <DialogDescription className="max-w-3xl leading-relaxed">
              Bundled presets are read-only. Duplicate one to customize it; every save creates an
              immutable version.
            </DialogDescription>
          </DialogHeader>

          <div className="flex shrink-0 flex-wrap items-center gap-2 border-border/50 border-b pb-4">
            <div className="inline-flex items-center rounded-lg bg-muted p-[2px]" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'presets'}
                className={cn(
                  'rounded-md px-2.5 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                  tab === 'presets'
                    ? 'bg-background font-medium text-foreground shadow-sm dark:bg-input dark:text-white'
                    : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => onTabChange('presets')}
              >
                Presets ({presets.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'suites'}
                className={cn(
                  'rounded-md px-2.5 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                  tab === 'suites'
                    ? 'bg-background font-medium text-foreground shadow-sm dark:bg-input dark:text-white'
                    : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => onTabChange('suites')}
              >
                My suites ({suites.length})
              </button>
            </div>
            <div className="relative min-w-48 flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={tab === 'presets' ? 'Search presets…' : 'Search suites…'}
                aria-label={tab === 'presets' ? 'Search presets' : 'Search suites'}
                className="pl-7"
              />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Refresh"
              aria-label="Refresh library"
              disabled={activeQuery.isFetching}
              onClick={() => void activeQuery.refetch()}
            >
              <RefreshCwIcon className={activeQuery.isFetching ? 'animate-spin' : undefined} />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <FileUpIcon />
              Import JSON
            </Button>
            <Button size="sm" onClick={() => onOpenSuite('new')}>
              <PlusIcon />
              New suite
            </Button>
          </div>

          {tab === 'presets' ? (
            <EvalSuitePresetBrowser orgId={orgId} search={search} onFork={setForkPreset} />
          ) : (
            <EvalSuiteSummaryList
              orgId={orgId}
              suites={suites}
              query={suitesQuery}
              search={search}
              onSearchClear={() => setSearch('')}
              onOpenSuite={onOpenSuite}
              onBrowsePresets={() => onTabChange('presets')}
              onImport={() => setImportOpen(true)}
            />
          )}
        </DialogContent>
      </Dialog>

      {forkPreset ? (
        <EvalForkPresetDialog
          key={forkPreset.key}
          orgId={orgId}
          preset={forkPreset}
          onClose={() => setForkPreset(null)}
          onOpenSuite={(newSuiteId) => {
            setForkPreset(null);
            onOpenSuite(newSuiteId);
          }}
        />
      ) : null}
      {importOpen ? (
        <EvalSuiteImportDialog
          orgId={orgId}
          onClose={() => setImportOpen(false)}
          onOpenSuite={(newSuiteId) => {
            setImportOpen(false);
            onOpenSuite(newSuiteId);
          }}
        />
      ) : null}
    </>
  );
}
