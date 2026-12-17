import type { EvalSuiteSummary } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { FileUpIcon, PencilIcon, PlusIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { evalSuiteQuery, evalSuitesQuery } from '@/shared/api/eval-lab';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { EvalSuiteEditor, type EvalSuiteEditorContext } from './eval-suite-editor';
import { EvalSuiteImportDialog } from './eval-suite-import-dialog';

export function EvalSuitesDialog({
  orgId,
  suiteId,
  onClose,
  onOpenSuite,
  onBackToList,
}: {
  orgId: string;
  suiteId: string | null;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
  onBackToList: () => void;
}) {
  const [importOpen, setImportOpen] = useState(false);
  if (suiteId) {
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
            className="flex max-h-[90vh] flex-col sm:max-w-5xl"
            data-testid="eval-suite-editor-dialog"
          >
            <DialogHeader>
              <DialogTitle className="sr-only">Suite editor</DialogTitle>
              <DialogDescription className="sr-only">
                Edit a custom or imported eval suite.
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <SuiteEditorBody
                orgId={orgId}
                suiteId={suiteId}
                onOpenSuite={onOpenSuite}
                onBack={onBackToList}
              />
            </div>
          </DialogContent>
        </Dialog>
        {importOpen ? (
          <EvalSuiteImportDialog
            orgId={orgId}
            onClose={() => setImportOpen(false)}
            onOpenSuite={(id) => {
              setImportOpen(false);
              onOpenSuite(id);
            }}
          />
        ) : null}
      </>
    );
  }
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
          className="flex max-h-[88vh] flex-col sm:max-w-4xl"
          data-testid="eval-suites-dialog"
        >
          <DialogHeader>
            <DialogTitle>Custom eval suites</DialogTitle>
            <DialogDescription>
              Org-local custom and imported suites. Saving changes creates a new immutable version;
              existing experiments keep their pinned snapshot.
            </DialogDescription>
          </DialogHeader>
          <SuitesList
            orgId={orgId}
            onOpenSuite={onOpenSuite}
            onOpenImport={() => setImportOpen(true)}
          />
        </DialogContent>
      </Dialog>
      {importOpen ? (
        <EvalSuiteImportDialog
          orgId={orgId}
          onClose={() => setImportOpen(false)}
          onOpenSuite={(id) => {
            setImportOpen(false);
            onOpenSuite(id);
          }}
        />
      ) : null}
    </>
  );
}

function SuitesList({
  orgId,
  onOpenSuite,
  onOpenImport,
}: {
  orgId: string;
  onOpenSuite: (suiteId: string) => void;
  onOpenImport: () => void;
}) {
  const query = useQuery(evalSuitesQuery(orgId));
  const items = query.data?.items ?? [];
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          title="Refresh suites"
          aria-label="Refresh suites"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCwIcon className={query.isFetching ? 'animate-spin' : undefined} />
        </Button>
        <Button variant="outline" size="sm" onClick={onOpenImport}>
          <FileUpIcon />
          Import JSON
        </Button>
        <Button size="sm" onClick={() => onOpenSuite('new')}>
          <PlusIcon />
          New suite
        </Button>
      </div>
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
        {query.isSuccess && items.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-10 text-center">
            <PencilIcon className="size-5 text-muted-foreground" />
            <p className="font-medium text-sm">No custom suites yet</p>
            <p className="max-w-md text-muted-foreground text-xs">
              Create a custom suite, fork a bundled preset, or import a suite JSON artifact.
            </p>
          </div>
        ) : null}
        {items.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2" data-testid="eval-suite-list">
            {items.map((suite) => (
              <SuiteCard key={suite.id} suite={suite} onOpen={() => onOpenSuite(suite.id)} />
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}

function SuiteCard({ suite, onOpen }: { suite: EvalSuiteSummary; onOpen: () => void }) {
  return (
    <Card size="sm" data-testid={`eval-suite-card-${suite.id}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="min-w-0 truncate">{suite.name}</CardTitle>
          <Badge variant="outline">{suite.sourceKind === 'imported' ? 'Imported' : 'Custom'}</Badge>
          <Badge variant="outline">v{suite.latestVersion}</Badge>
        </div>
        {suite.description ? (
          <p className="line-clamp-2 text-muted-foreground text-sm">{suite.description}</p>
        ) : (
          <p className="text-muted-foreground text-sm">No description.</p>
        )}
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">
          Updated {relativeTimeText(suite.updatedAt)}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={onOpen}>
          <PencilIcon />
          Open editor
        </Button>
      </CardContent>
    </Card>
  );
}

function SuiteEditorBody({
  orgId,
  suiteId,
  onOpenSuite,
  onBack,
}: {
  orgId: string;
  suiteId: string;
  onOpenSuite: (suiteId: string) => void;
  onBack: () => void;
}) {
  const query = useQuery({
    ...evalSuiteQuery(orgId, suiteId),
    enabled: suiteId !== 'new' && Boolean(orgId),
  });
  if (suiteId === 'new') {
    return (
      <EvalSuiteEditor
        orgId={orgId}
        suiteId={null}
        initial={null}
        onCreated={onOpenSuite}
        onBack={onBack}
      />
    );
  }
  const latestVersion = query.data?.versions.at(-1);
  if (query.data && latestVersion) {
    const context: EvalSuiteEditorContext = {
      suite: query.data.suite,
      version: latestVersion,
    };
    return (
      <EvalSuiteEditor
        key={suiteId}
        orgId={orgId}
        suiteId={suiteId}
        initial={context}
        onCreated={onOpenSuite}
        onBack={onBack}
        onDeleted={onBack}
      />
    );
  }
  if (query.data && !latestVersion) {
    return (
      <div className="flex flex-col items-start gap-2 p-4">
        <p className="text-destructive text-sm">
          This suite has no versions on the server. Import or create a suite instead.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          Back to suites
        </Button>
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-col items-start gap-2 p-4">
        <p className="text-destructive text-sm" role="alert">
          Could not load suite: {query.error.message}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Retry
          </Button>
          <Button variant="outline" size="sm" onClick={onBack}>
            Back to suites
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-center py-12 text-muted-foreground">
      <Spinner className="size-5" />
    </div>
  );
}
