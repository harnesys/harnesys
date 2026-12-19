import { useQuery } from '@tanstack/react-query';
import { evalSuiteQuery } from '@/shared/api/eval-lab';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { EvalSuiteEditor, type EvalSuiteEditorContext } from './eval-suite-editor';

export function SuiteEditorBody({
  orgId,
  suiteId,
  onOpenSuite,
  onBack,
  onDeleted,
  onDirtyChange,
}: {
  orgId: string;
  suiteId: string;
  onOpenSuite: (suiteId: string) => void;
  onBack: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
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
        onDirtyChange={onDirtyChange}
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
        versions={query.data.versions}
        onCreated={onOpenSuite}
        onBack={onBack}
        onDeleted={onDeleted}
        onDirtyChange={onDirtyChange}
      />
    );
  }
  if (query.data && !latestVersion) {
    return (
      <div className="flex flex-1 flex-col items-start justify-center gap-2 p-4">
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
      <div className="flex flex-1 flex-col items-start justify-center gap-2 p-4">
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
    <div className="flex flex-1 items-center justify-center py-12 text-muted-foreground">
      <Spinner className="size-5" />
    </div>
  );
}
