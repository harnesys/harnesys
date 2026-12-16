import { DatabaseIcon, LoaderCircleIcon } from 'lucide-react';

export function SourceIndexIndicator({
  indexingEnabled,
  watchEnabled,
  indexing,
}: {
  indexingEnabled: boolean;
  watchEnabled: boolean;
  indexing: boolean;
}) {
  if (!indexingEnabled) {
    return null;
  }
  if (watchEnabled && indexing) {
    return (
      <span title="Indexing…" className="flex items-center">
        <LoaderCircleIcon
          className="size-2.5 animate-spin text-muted-foreground"
          aria-label="Indexing"
          data-testid="source-indexing-spinner"
        />
      </span>
    );
  }
  return (
    <span title="Indexing enabled" className="flex items-center">
      <DatabaseIcon
        className="size-2.5 text-muted-foreground"
        aria-label="Indexing enabled"
        data-testid="source-indexed"
      />
    </span>
  );
}
