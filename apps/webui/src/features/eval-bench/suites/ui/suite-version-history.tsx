import type { EvalSuiteVersion } from '@harnesys/contracts';
import { ChevronDownIcon, DownloadIcon, HistoryIcon, RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { exportEvalSuite } from '@/shared/api/eval-lab';
import { downloadJson } from '@/shared/lib/download-json';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { shortHash } from '../../lab/model/lab-patch';
import { EvalLabSuitePreview } from '../../lab/ui/eval-lab-suite-preview';
import { suiteErrorMessage, suiteExportFileName } from '../model/suite-artifact';

export function SuiteVersionHistory({
  orgId,
  suiteId,
  versions,
  currentVersion,
  onRestore,
}: {
  orgId: string;
  suiteId: string;
  versions: EvalSuiteVersion[];
  currentVersion: EvalSuiteVersion | null;
  onRestore: (version: EvalSuiteVersion) => void;
}) {
  const [previewVersion, setPreviewVersion] = useState<number | null>(null);
  const [exportingVersion, setExportingVersion] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ordered = [...versions].sort((left, right) => right.version - left.version);
  const latestVersion = ordered[0]?.version ?? null;

  const handleExport = async (version: EvalSuiteVersion) => {
    setExportingVersion(version.version);
    setError(null);
    try {
      const artifact = await exportEvalSuite(orgId, suiteId, version.version);
      downloadJson(suiteExportFileName(version.definition.name, version.version), artifact);
    } catch (caught) {
      setError(suiteErrorMessage(caught, 'Could not export suite version'));
    } finally {
      setExportingVersion(null);
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="suite-version-history">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium text-sm">Version history</span>
        <span className="text-muted-foreground text-xs">
          Every saved change creates an immutable version. Restoring copies an older definition into
          your draft; save to publish it as a new version.
        </span>
      </div>
      {error ? (
        <p
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-destructive text-xs"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {ordered.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-muted-foreground text-sm">
          No saved versions yet. Create the suite to save version 1.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {ordered.map((version) => {
            const criteriaCount = version.definition.cases.reduce(
              (sum, item) => sum + item.criteria.length,
              0,
            );
            const previewOpen = previewVersion === version.version;
            return (
              <section
                key={version.id}
                className="rounded-lg border bg-card/50"
                data-testid={`suite-version-${version.version}`}
              >
                <div className="flex flex-wrap items-center gap-2 p-3">
                  <Badge variant="outline">v{version.version}</Badge>
                  {version.version === latestVersion ? (
                    <Badge variant="outline" className="text-muted-foreground">
                      latest
                    </Badge>
                  ) : null}
                  {currentVersion?.version === version.version ? (
                    <Badge variant="outline" className="text-muted-foreground">
                      loaded
                    </Badge>
                  ) : null}
                  <span className="font-medium text-sm">{version.definition.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {version.definition.cases.length}{' '}
                    {version.definition.cases.length === 1 ? 'case' : 'cases'} · {criteriaCount}{' '}
                    checks · saved {relativeTimeText(version.createdAt)}
                  </span>
                  <span
                    className="ml-auto font-mono text-muted-foreground text-xs"
                    title={version.hash}
                  >
                    {shortHash(version.hash)}
                  </span>
                  <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setPreviewVersion(previewOpen ? null : version.version)}
                    >
                      <ChevronDownIcon
                        className={
                          previewOpen ? 'rotate-180 transition-transform' : 'transition-transform'
                        }
                      />
                      {previewOpen ? 'Hide' : 'Preview'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={exportingVersion !== null}
                      onClick={() => void handleExport(version)}
                    >
                      <DownloadIcon />
                      {exportingVersion === version.version ? 'Exporting…' : 'Export'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={currentVersion?.version === version.version}
                      onClick={() => onRestore(version)}
                    >
                      <RotateCcwIcon />
                      {currentVersion?.version === version.version
                        ? 'Current version'
                        : 'Restore as draft'}
                    </Button>
                  </div>
                </div>
                {previewOpen ? (
                  <div className="border-t p-3">
                    <EvalLabSuitePreview definition={version.definition} hideHeader />
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <HistoryIcon className="size-3.5" />
        The history is stored on the server; existing experiments remain pinned to the version they
        used.
      </div>
    </div>
  );
}
