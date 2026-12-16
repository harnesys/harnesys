import type { KnowledgeSearchError } from '@harnesys/studio-shared';
import { FolderIcon, XIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { ALL_SOURCES } from '../model/semantic-search';

interface SemanticSearchScopeProps {
  projects: Array<{ id: string; name: string }>;
  sourceId: string;
  onSourceId: (sourceId: string) => void;
  dir: string;
  onClearDir: () => void;
  errors: KnowledgeSearchError[];
}

export function SemanticSearchScope({
  projects,
  sourceId,
  onSourceId,
  dir,
  onClearDir,
  errors,
}: SemanticSearchScopeProps) {
  const items = [
    { value: ALL_SOURCES, label: 'All sources' },
    ...projects.map((project) => ({ value: project.id, label: project.name })),
  ];
  return (
    <div className="flex items-center gap-2">
      <Select
        items={items}
        value={sourceId}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onSourceId(next);
          }
        }}
      >
        <SelectTrigger
          className="h-7 w-56"
          aria-label="Search scope"
          data-testid="semantic-search-scope"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_SOURCES}>All sources</SelectItem>
          {projects.map((project) => (
            <SelectItem key={project.id} value={project.id}>
              {project.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {dir.length === 0 ? null : (
        <span
          className="flex max-w-64 items-center gap-1 rounded-md border px-1 py-0.5 font-mono text-[11px] text-muted-foreground"
          data-testid="semantic-search-dir"
          title={dir}
        >
          <FolderIcon className="size-3 shrink-0" />
          <span className="truncate">{dir}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Clear folder scope"
            data-testid="semantic-search-dir-clear"
            onClick={onClearDir}
          >
            <XIcon />
          </Button>
        </span>
      )}
      {errors.length > 0 ? (
        <span
          className="truncate text-status-warn text-xs"
          title={errors.map((error) => `${error.sourceName}: ${error.message}`).join('\n')}
          data-testid="semantic-search-errors"
        >
          {errors.map((error) => error.sourceName).join(', ')} unavailable
        </span>
      ) : null}
    </div>
  );
}
