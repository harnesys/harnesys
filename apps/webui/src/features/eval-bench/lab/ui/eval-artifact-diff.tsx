import type { EvalTrialArtifactView } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import {
  compareManifests,
  formatBytes,
  manifestOf,
  patchOf,
  shortSha,
} from '../model/eval-artifact-model';

export function EvalArtifactList({ artifacts }: { artifacts: readonly EvalTrialArtifactView[] }) {
  const files = manifestOf(artifacts);
  const patch = patchOf(artifacts);
  const patchText = patch?.contentText ?? null;
  if (artifacts.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        No artifacts were captured for this run (no workspace or collection empty).
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
        <span>{files.length} manifest files</span>
        <span>·</span>
        <span>{patch ? 'patch captured' : 'no patch'}</span>
      </div>
      {files.length > 0 ? (
        <div className="max-h-40 overflow-auto rounded-lg border bg-muted/20">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="px-2 py-1 font-medium">Path</th>
                <th className="px-2 py-1 font-medium">Size</th>
                <th className="px-2 py-1 font-medium">SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {files.map((file) => (
                <tr key={file.path} className="border-border/40 border-b last:border-b-0">
                  <td className="px-2 py-1 font-mono">
                    {file.path}
                    {file.executable ? (
                      <Badge variant="outline" className="ml-1.5 text-[10px]">
                        exec
                      </Badge>
                    ) : null}
                  </td>
                  <td className="px-2 py-1 text-muted-foreground">{formatBytes(file.sizeBytes)}</td>
                  <td className="px-2 py-1 font-mono text-muted-foreground" title={file.sha256}>
                    {shortSha(file.sha256)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {patch ? (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium">Patch</span>
            <span className="font-mono text-muted-foreground">
              {patch.path} · {formatBytes(patch.sizeBytes)}
            </span>
            {patch.truncated ? (
              <Badge variant="outline" className="border-status-warn/30 text-status-warn">
                Truncated
              </Badge>
            ) : null}
          </div>
          {patchText && patchText.length > 0 ? (
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/20 p-2 font-mono text-xs">
              {patchText}
            </pre>
          ) : (
            <p className="text-muted-foreground text-xs">Patch content is empty.</p>
          )}
          {patch.truncated ? (
            <p className="text-[11px] text-status-warn">
              Patch was truncated by the artifact collector at {formatBytes(patch.sizeBytes)} total.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">No file changes were captured in the patch.</p>
      )}
    </div>
  );
}

function PatchColumn({ label, patch }: { label: string; patch: EvalTrialArtifactView | null }) {
  const text = patch?.contentText ?? null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-xs">{label}</span>
        {patch?.truncated ? (
          <Badge variant="outline" className="border-status-warn/30 text-status-warn">
            Truncated
          </Badge>
        ) : null}
      </div>
      {text && text.length > 0 ? (
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/20 p-2 font-mono text-xs">
          {text}
        </pre>
      ) : (
        <p className="rounded-lg border bg-muted/20 p-2 text-muted-foreground text-xs">
          No patch text captured.
        </p>
      )}
    </div>
  );
}

export function EvalArtifactDiff({
  leftLabel,
  rightLabel,
  leftArtifacts,
  rightArtifacts,
}: {
  leftLabel: string;
  rightLabel: string;
  leftArtifacts: readonly EvalTrialArtifactView[];
  rightArtifacts: readonly EvalTrialArtifactView[];
}) {
  const comparison = compareManifests(manifestOf(leftArtifacts), manifestOf(rightArtifacts));
  const leftPatch = patchOf(leftArtifacts);
  const rightPatch = patchOf(rightArtifacts);
  const hasChanges =
    comparison.added.length > 0 ||
    comparison.removed.length > 0 ||
    comparison.changed.length > 0 ||
    (leftPatch?.sha256 ?? null) !== (rightPatch?.sha256 ?? null);
  return (
    <div className="flex flex-col gap-3" data-testid="eval-artifact-diff">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Manifest diff</span>
        <Badge variant="outline" className="border-status-ok/30 text-status-ok">
          +{comparison.added.length} added
        </Badge>
        <Badge variant="outline" className="border-destructive/30 text-destructive">
          -{comparison.removed.length} removed
        </Badge>
        <Badge variant="outline" className="border-status-warn/30 text-status-warn">
          ~{comparison.changed.length} changed
        </Badge>
        <span className="text-muted-foreground">{comparison.unchangedCount} identical</span>
        {!hasChanges ? (
          <span className="text-muted-foreground">No artifact differences</span>
        ) : null}
      </div>
      {comparison.added.length > 0 ||
      comparison.removed.length > 0 ||
      comparison.changed.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-lg border bg-muted/20 px-2.5 py-2 font-mono text-xs">
          {comparison.added.map((file) => (
            <span key={`added-${file.path}`} className="text-status-ok">
              + {file.path}
            </span>
          ))}
          {comparison.removed.map((file) => (
            <span key={`removed-${file.path}`} className="text-destructive">
              - {file.path}
            </span>
          ))}
          {comparison.changed.map((file) => (
            <span key={`changed-${file.path}`} className="text-status-warn">
              ~ {file.path} ({shortSha(file.leftSha)} → {shortSha(file.rightSha)})
            </span>
          ))}
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        <PatchColumn label={leftLabel} patch={leftPatch} />
        <PatchColumn label={rightLabel} patch={rightPatch} />
      </div>
    </div>
  );
}
