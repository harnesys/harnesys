import type { EvalSuiteSummary } from '@harnesys/contracts';
import type { UseQueryResult } from '@tanstack/react-query';
import {
  DownloadIcon,
  FileUpIcon,
  LayersIcon,
  MoreHorizontalIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { type EvalSuiteListResponse, exportEvalSuite } from '@/shared/api/eval-lab';
import { studioPath } from '@/shared/config/routes';
import { downloadJson } from '@/shared/lib/download-json';
import { relativeTimeText } from '@/shared/lib/relative-time';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/alert-dialog';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { suiteErrorMessage, suiteExportFileName } from '../model/suite-artifact';
import { clearStoredSuiteDraft, suiteDraftStorageKey } from '../model/suite-draft-storage';
import { matchesSuiteSearch } from '../model/suite-search';
import { useDeleteEvalSuite } from '../model/use-eval-suites';
import { EvalSuiteCopyDialog, type EvalSuiteCopySource } from './eval-suite-copy-dialog';

export function EvalSuiteSummaryList({
  orgId,
  suites,
  query,
  search,
  onSearchClear,
  onOpenSuite,
  onBrowsePresets,
  onImport,
}: {
  orgId: string;
  suites: EvalSuiteSummary[];
  query: UseQueryResult<EvalSuiteListResponse>;
  search: string;
  onSearchClear: () => void;
  onOpenSuite: (suiteId: string) => void;
  onBrowsePresets: () => void;
  onImport: () => void;
}) {
  const navigate = useNavigate();
  const deleteSuite = useDeleteEvalSuite(orgId);
  const [copySource, setCopySource] = useState<EvalSuiteCopySource | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EvalSuiteSummary | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const filteredSuites = useMemo(
    () =>
      suites.filter((suite) =>
        matchesSuiteSearch(
          [suite.name, suite.description, suite.tags.join(' '), suite.sourceKind],
          search,
        ),
      ),
    [suites, search],
  );

  const handleExportSuite = async (suite: EvalSuiteSummary) => {
    setExportingId(suite.id);
    try {
      const artifact = await exportEvalSuite(orgId, suite.id);
      downloadJson(suiteExportFileName(artifact.definition.name, suite.latestVersion), artifact);
    } catch (caught) {
      toast.add({
        title: 'Could not export suite',
        description: suiteErrorMessage(caught, 'Export failed'),
      });
    } finally {
      setExportingId(null);
    }
  };

  const confirmDelete = () => {
    const target = deleteTarget;
    if (!target) {
      return;
    }
    deleteSuite.mutate(target.id, {
      onSuccess: () => {
        clearStoredSuiteDraft(suiteDraftStorageKey(orgId, target.id));
        toast.add({ title: 'Suite deleted', description: target.name });
        setDeleteTarget(null);
      },
      onError: (caught: unknown) => {
        toast.add({
          title: 'Could not delete suite',
          description: suiteErrorMessage(caught, 'Delete failed'),
        });
        setDeleteTarget(null);
      },
    });
  };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {query.isPending ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Spinner className="size-5" />
          </div>
        ) : null}
        {query.isError ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-destructive text-sm" role="alert">
              Could not load suites: {query.error.message}
            </p>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        ) : null}
        {query.isSuccess && suites.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/20 px-4 py-12 text-center">
            <p className="font-medium text-sm">No custom suites yet</p>
            <p className="max-w-md text-muted-foreground text-xs">
              Start from scratch, duplicate a bundled preset, or import a suite JSON file.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => onOpenSuite('new')}>
                <PlusIcon />
                New suite
              </Button>
              <Button variant="outline" size="sm" onClick={onBrowsePresets}>
                Browse presets
              </Button>
              <Button variant="outline" size="sm" onClick={onImport}>
                <FileUpIcon />
                Import JSON
              </Button>
            </div>
          </div>
        ) : null}
        {query.isSuccess && suites.length > 0 && filteredSuites.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/20 px-4 py-10 text-center">
            <p className="font-medium text-sm">No suites match “{search.trim()}”</p>
            <Button variant="outline" size="sm" onClick={onSearchClear}>
              Clear search
            </Button>
          </div>
        ) : null}
        {filteredSuites.length > 0 ? (
          <div className="flex flex-col gap-0.5" data-testid="eval-suite-list">
            {filteredSuites.map((suite) => (
              <SuiteRow
                key={suite.id}
                suite={suite}
                exporting={exportingId === suite.id}
                onOpen={() => onOpenSuite(suite.id)}
                onUse={() =>
                  void navigate(
                    `${studioPath.evalNew(orgId)}?suite=${encodeURIComponent(suite.id)}`,
                  )
                }
                onDuplicate={() =>
                  setCopySource({
                    kind: 'suite',
                    suiteId: suite.id,
                    sourceName: suite.name,
                  })
                }
                onExport={() => void handleExportSuite(suite)}
                onDelete={() => setDeleteTarget(suite)}
              />
            ))}
          </div>
        ) : null}
      </div>

      {copySource ? (
        <EvalSuiteCopyDialog
          orgId={orgId}
          source={copySource}
          onClose={() => setCopySource(null)}
          onCreated={() => {
            setCopySource(null);
          }}
        />
      ) : null}
      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete suite?</AlertDialogTitle>
            <AlertDialogDescription>
              “{deleteTarget?.name}” and all of its versions will be removed. Existing experiments
              keep their pinned suite snapshot and remain exportable.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteSuite.isPending}
              onClick={confirmDelete}
            >
              <Trash2Icon />
              {deleteSuite.isPending ? 'Deleting…' : 'Delete suite'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function SuiteRow({
  suite,
  exporting,
  onOpen,
  onUse,
  onDuplicate,
  onExport,
  onDelete,
}: {
  suite: EvalSuiteSummary;
  exporting: boolean;
  onOpen: () => void;
  onUse: () => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="flex flex-wrap items-start gap-3 rounded-lg px-2.5 py-3 transition-colors hover:bg-muted/30"
      data-testid={`eval-suite-card-${suite.id}`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {suite.sourceKind === 'imported' ? (
            <FileUpIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <LayersIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <button
            type="button"
            className="truncate text-left font-medium text-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={onOpen}
          >
            {suite.name}
          </button>
          <Badge variant="outline">{suite.sourceKind === 'imported' ? 'Imported' : 'Custom'}</Badge>
          <Badge variant="outline">v{suite.latestVersion}</Badge>
          {suite.requiresCommands ? (
            <Badge
              variant="outline"
              className="border-status-warn/30 bg-status-warn/10 text-status-warn"
            >
              command checks
            </Badge>
          ) : null}
          {suite.requiresJudge ? (
            <Badge variant="outline" className="border-live/30 bg-live/10 text-live">
              judge checks
            </Badge>
          ) : null}
        </div>
        {suite.description ? (
          <p className="line-clamp-2 text-foreground/75 text-sm leading-relaxed">
            {suite.description}
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">No description.</p>
        )}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground text-xs">
          <span>
            {suite.caseCount} {suite.caseCount === 1 ? 'case' : 'cases'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Updated {relativeTimeText(suite.updatedAt)}</span>
          {suite.tags.length > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="flex flex-wrap items-center gap-x-1.5">
                {suite.tags.slice(0, 5).map((tag) => (
                  <Badge
                    key={tag}
                    variant="outline"
                    className="h-4 px-1.5 font-normal text-[10px] text-muted-foreground"
                  >
                    #{tag}
                  </Badge>
                ))}
              </span>
            </>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="outline" size="sm" onClick={onOpen}>
          Open
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title="Suite actions"
                aria-label={`Actions for ${suite.name}`}
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={onUse}>
              <PlusIcon />
              Use in new eval
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDuplicate}>Duplicate</DropdownMenuItem>
            <DropdownMenuItem disabled={exporting} onClick={onExport}>
              <DownloadIcon />
              {exporting ? 'Exporting…' : 'Export JSON'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
