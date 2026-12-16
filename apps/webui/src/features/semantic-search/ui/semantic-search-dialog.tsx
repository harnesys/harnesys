import type { KnowledgeSearchHit } from '@harnesys/studio-shared';
import { BrainCircuitIcon, XIcon } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { useProjects } from '@/entities/project';
import { useOrgId } from '@/shared/config/location';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogTitle } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { useOpenSemanticHit } from '../model/open-semantic-hit';
import {
  ALL_SOURCES,
  type SemanticSearchOptions,
  useSemanticSearch,
} from '../model/semantic-search';
import { SemanticSearchResults } from './semantic-search-results';
import { SemanticSearchScope } from './semantic-search-scope';

const DEBOUNCE_MS = 250;

export function SemanticSearchDialog({
  onResolve,
  data,
}: DialogComponentProps<void, SemanticSearchOptions>) {
  const orgId = useOrgId() ?? '';
  const { data: projects } = useProjects();
  const [q, setQ] = useState(data?.initialQuery ?? '');
  const [sourceId, setSourceId] = useState(data?.sourceId ?? ALL_SOURCES);
  const [dir, setDir] = useState(data?.dir ?? '');
  const debouncedQ = useDebouncedValue(q.trim(), DEBOUNCE_MS);
  const search = useSemanticSearch({ orgId, query: debouncedQ, sourceId, dir });
  const hits = search.data?.hits ?? [];
  const errors = search.data?.errors ?? [];
  const queryKey = [debouncedQ, sourceId, dir].join('\n');
  const [selection, setSelection] = useState({ key: queryKey, index: 0 });
  const selected = selection.key === queryKey ? selection.index : 0;
  const activeIndex = hits.length === 0 ? -1 : Math.min(selected, hits.length - 1);
  const activeHit = activeIndex >= 0 ? hits[activeIndex] : undefined;
  const openHit = useOpenSemanticHit();
  const handleOpen = (hit: KnowledgeSearchHit) => {
    openHit(hit);
    onResolve?.();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (hits.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelection({ key: queryKey, index: Math.min(activeIndex + 1, hits.length - 1) });
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelection({ key: queryKey, index: Math.max(activeIndex - 1, 0) });
      return;
    }
    if (event.key === 'Enter' && activeHit !== undefined) {
      event.preventDefault();
      handleOpen(activeHit);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="semantic-search-dialog">
      <DialogTitle className="flex items-baseline gap-2 text-sm">
        Semantic Search
        <span className="font-normal text-muted-foreground text-xs">
          {summaryText(debouncedQ, hits.length, search.data?.truncated === true)}
        </span>
        {search.isFetching ? <Spinner className="size-3" /> : null}
      </DialogTitle>
      <div className="relative flex items-center">
        <BrainCircuitIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
        <Input
          autoFocus
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search indexed knowledge across sources"
          aria-label="Semantic search query"
          data-testid="semantic-search-query"
          className="h-9 pr-10 pl-8 text-sm"
        />
        {q.length > 0 ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="absolute right-1.5"
            aria-label="Clear query"
            onClick={() => {
              setQ('');
            }}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
      <SemanticSearchScope
        projects={projects ?? []}
        sourceId={sourceId}
        onSourceId={(next) => {
          setSourceId(next);
          setDir('');
        }}
        dir={dir}
        onClearDir={() => {
          setDir('');
        }}
        errors={errors}
      />
      <SemanticSearchResults
        query={debouncedQ}
        pending={search.isPending}
        hits={hits}
        error={search.error instanceof Error ? search.error : null}
        selectedIndex={activeIndex}
        onSelect={(index) => {
          setSelection({ key: queryKey, index });
        }}
        onOpen={handleOpen}
        showSource={sourceId === ALL_SOURCES}
      />
    </div>
  );
}

function summaryText(debouncedQuery: string, hitCount: number, truncated: boolean): string {
  if (debouncedQuery.length === 0) {
    return '';
  }
  if (hitCount === 0) {
    return 'No hits';
  }
  return `${hitCount}${truncated ? '+' : ''} ${hitCount === 1 ? 'hit' : 'hits'}`;
}
