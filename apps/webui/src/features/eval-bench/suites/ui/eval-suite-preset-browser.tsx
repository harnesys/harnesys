import type { EvalPresetView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangleIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { evalPresetsQuery } from '@/shared/api/eval-lab';
import { studioPath } from '@/shared/config/routes';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { shortHash } from '../../lab/model/lab-patch';
import { EvalLabSuitePreview } from '../../lab/ui/eval-lab-suite-preview';
import { matchesSuiteSearch } from '../model/suite-search';

export function EvalSuitePresetBrowser({
  orgId,
  search,
  onFork,
}: {
  orgId: string;
  search: string;
  onFork: (preset: EvalPresetView) => void;
}) {
  const navigate = useNavigate();
  const presetsQuery = useQuery(evalPresetsQuery(orgId));
  const [selectedPresetKey, setSelectedPresetKey] = useState<string | null>(null);
  const presets = presetsQuery.data?.items ?? [];
  const filteredPresets = useMemo(
    () =>
      presets.filter((preset) =>
        matchesSuiteSearch(
          [preset.name, preset.description, preset.tags.join(' '), preset.key],
          search,
        ),
      ),
    [presets, search],
  );
  const selectedPreset =
    filteredPresets.find((preset) => preset.key === selectedPresetKey) ??
    filteredPresets[0] ??
    null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden md:flex-row">
      <div className="flex min-h-0 w-full flex-col gap-1 overflow-y-auto rounded-lg border p-1.5 md:w-72 md:shrink-0">
        {presetsQuery.isPending ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Spinner className="size-5" />
          </div>
        ) : null}
        {presetsQuery.isError ? (
          <div className="flex flex-col items-start gap-2 p-2">
            <p className="text-destructive text-xs" role="alert">
              Could not load presets: {presetsQuery.error.message}
            </p>
            <Button variant="outline" size="xs" onClick={() => void presetsQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : null}
        {presetsQuery.isSuccess && presets.length === 0 ? (
          <p className="p-2 text-muted-foreground text-xs">
            No bundled presets are available from the server.
          </p>
        ) : null}
        {presetsQuery.isSuccess && presets.length > 0 && filteredPresets.length === 0 ? (
          <p className="p-2 text-muted-foreground text-xs">No presets match “{search.trim()}”.</p>
        ) : null}
        {filteredPresets.map((preset) => {
          const active = selectedPreset?.key === preset.key;
          return (
            <button
              key={preset.key}
              type="button"
              className={cn(
                'flex w-full flex-col gap-1 rounded-lg px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
                active
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
              )}
              aria-pressed={active}
              onClick={() => setSelectedPresetKey(preset.key)}
            >
              <span className="flex w-full items-center gap-2">
                <span className="truncate font-medium text-foreground text-sm">{preset.name}</span>
                {preset.requiresCommands ? (
                  <AlertTriangleIcon
                    className="size-3.5 shrink-0 text-status-warn"
                    aria-label="Runs command checks"
                  />
                ) : null}
              </span>
              <span className="line-clamp-2 text-xs">{preset.description}</span>
              <span className="flex flex-wrap items-center gap-1 text-[11px]">
                <span>
                  {preset.caseCount} {preset.caseCount === 1 ? 'case' : 'cases'}
                </span>
                <span>·</span>
                <span>
                  {preset.defaultRepeats} {preset.defaultRepeats === 1 ? 'repeat' : 'repeats'}
                </span>
                {preset.tags.slice(0, 2).map((tag) => (
                  <span key={tag} className="rounded bg-background/60 px-1">
                    {tag}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-lg border p-4">
        {selectedPreset ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-heading font-medium text-lg">{selectedPreset.name}</h2>
                  <Badge variant="outline">Bundled</Badge>
                  <Badge variant="outline">v{selectedPreset.version}</Badge>
                  <span
                    className="font-mono text-muted-foreground text-xs"
                    title={selectedPreset.hash}
                  >
                    {shortHash(selectedPreset.hash)}
                  </span>
                </div>
                <p className="text-muted-foreground text-sm">{selectedPreset.description}</p>
              </div>
            </div>
            <EvalLabSuitePreview definition={selectedPreset.definition} hideHeader />
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Button type="button" size="sm" onClick={() => onFork(selectedPreset)}>
                Duplicate &amp; edit
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  void navigate(
                    `${studioPath.evalNew(orgId)}?preset=${encodeURIComponent(selectedPreset.key)}`,
                  )
                }
              >
                Use in new eval
              </Button>
              <span className="text-muted-foreground text-xs">
                Read-only preset shipped with the app.
              </span>
            </div>
          </>
        ) : null}
        {!selectedPreset && presetsQuery.isSuccess && filteredPresets.length > 0 ? (
          <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
            Select a preset to see its cases and details.
          </div>
        ) : null}
      </div>
    </div>
  );
}
