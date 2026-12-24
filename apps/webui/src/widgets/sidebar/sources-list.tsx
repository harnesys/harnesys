import { useQuery } from '@tanstack/react-query';
import { HardDriveIcon } from 'lucide-react';
import { useParams } from 'react-router';
import { listSourcesQuery, type Source } from '@/shared/api/sources';
import { cn } from '@/shared/lib/utils';
import { FolderTypeIcon } from '@/shared/ui/icons';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';

interface SourcesListProps {
  onSelect?: (source: Source) => void;
  selectedSourceId?: string | null;
}

export function SourcesList({ onSelect, selectedSourceId }: SourcesListProps) {
  const { orgId } = useParams();
  const { data, error } = useQuery(listSourcesQuery(orgId ?? ''));

  if (!orgId) {
    return null;
  }

  const sources = data?.sources ?? [];

  return (
    <div className="flex flex-col gap-1" data-testid="sources-list">
      <div className="px-2.5 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        Sources
      </div>
      {error ? <p className="px-2.5 text-destructive text-xs">{error.message}</p> : null}
      {sources.map((source) => {
        const selected = source.id === selectedSourceId;
        return (
          <button
            key={source.id}
            type="button"
            data-testid={`source-item-${source.id}`}
            className={cn(
              'flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm',
              selected
                ? `text-sidebar-accent-foreground ${SIDEBAR_SELECTED_ROW}`
                : 'text-sidebar-foreground hover:bg-sidebar-accent',
            )}
            onClick={() => onSelect?.(source)}
          >
            {source.isDefault ? (
              <HardDriveIcon className="size-3.5 shrink-0 opacity-70" />
            ) : (
              <FolderTypeIcon className="opacity-70" size="xs" />
            )}
            <span className="truncate">{source.name}</span>
          </button>
        );
      })}
      {sources.length === 0 && !error ? (
        <p className="px-2.5 text-muted-foreground text-xs">No sources yet</p>
      ) : null}
    </div>
  );
}
