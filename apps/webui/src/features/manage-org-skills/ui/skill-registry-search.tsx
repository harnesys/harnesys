import type { SkillSearchHit } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  FolderGit2Icon,
  PackageIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Skeleton } from '@/shared/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import {
  countRepositories,
  formatInstalls,
  groupSearchHits,
  isSearchableQuery,
  type SkillSortMode,
  sortHitGroups,
} from '../model/skill-registry';

const SUGGESTED_QUERIES = ['code review', 'pdf', 'tests', 'changelog'];

interface SkillRegistrySearchProps {
  query: string;
  onQueryChange: (value: string) => void;
  sort: SkillSortMode;
  onSortChange: (mode: SkillSortMode) => void;
  hits: ReadonlyArray<SkillSearchHit>;
  pending: boolean;
  errorText: string;
  degradedHint: string;
  onRetry: () => void;
  onPick: (hit: SkillSearchHit) => void;
  onUseGitUrl: () => void;
}

export function SkillRegistrySearch({
  query,
  onQueryChange,
  sort,
  onSortChange,
  hits,
  pending,
  errorText,
  degradedHint,
  onRetry,
  onPick,
  onUseGitUrl,
}: SkillRegistrySearchProps) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const groups = sortHitGroups(groupSearchHits(hits), sort);
  const active = groups.length === 0 ? -1 : Math.min(activeIndex, groups.length - 1);
  const searchable = isSearchableQuery(query);

  const toggleCopies = (key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && groups.length > 0) {
      event.preventDefault();
      setActiveIndex(Math.min(active + 1, groups.length - 1));
      return;
    }
    if (event.key === 'ArrowUp' && groups.length > 0) {
      event.preventDefault();
      setActiveIndex(Math.max(active - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      const group = active >= 0 ? groups[active] : undefined;
      if (group) {
        event.preventDefault();
        onPick(group.hit);
      }
    }
  };

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="relative flex items-center">
        <SearchIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
        <Input
          autoFocus
          value={query}
          onChange={(event) => {
            onQueryChange(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search skills by name, topic or author"
          aria-label="Search the skills registry"
          data-testid="install-skill-search"
          className="h-9 pr-8 pl-8"
        />
        {query.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="absolute right-1.5"
            aria-label="Clear search"
            onClick={() => {
              onQueryChange('');
              setActiveIndex(0);
            }}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>

      {errorText.length > 0 ? (
        <Notice tone="error" text={errorText} actionLabel="Retry" onAction={onRetry} />
      ) : null}
      {degradedHint.length > 0 ? (
        <Notice
          tone="warning"
          text={degradedHint}
          actionLabel="Use git URL"
          onAction={onUseGitUrl}
        />
      ) : null}

      {groups.length > 0 ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-xs">
            {groups.length} {groups.length === 1 ? 'skill' : 'skills'} across{' '}
            {countRepositories(groups)}{' '}
            {countRepositories(groups) === 1 ? 'repository' : 'repositories'}
          </p>
          <ToggleGroup
            aria-label="Sort results"
            variant="segment"
            size="sm"
            value={[sort]}
            onValueChange={(value) => {
              const next = value[0];
              if (next === 'relevance' || next === 'installs' || next === 'name') {
                onSortChange(next);
                setActiveIndex(0);
              }
            }}
          >
            <ToggleGroupItem value="relevance">Best match</ToggleGroupItem>
            <ToggleGroupItem value="installs">Installs</ToggleGroupItem>
            <ToggleGroupItem value="name">A–Z</ToggleGroupItem>
          </ToggleGroup>
        </div>
      ) : null}

      <div className="max-h-[52vh] min-h-0 overflow-y-auto rounded-xl border border-border/60">
        {pending ? <HitSkeletons /> : null}
        {!pending && !searchable ? <SearchIntro onQuery={onQueryChange} /> : null}
        {!pending &&
        searchable &&
        groups.length === 0 &&
        errorText.length === 0 &&
        degradedHint.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center">
            <p className="font-medium text-sm">No skills match “{query.trim()}”</p>
            <p className="max-w-sm text-muted-foreground text-xs">
              Try a different keyword, or install straight from a git repository URL.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1"
              onClick={onUseGitUrl}
            >
              Use git URL
            </Button>
          </div>
        ) : null}
        {!pending && groups.length > 0
          ? groups.map((group, index) => {
              const open = expanded.has(group.hit.skillId);
              return (
                <div
                  key={group.hit.id}
                  className={cn(
                    'flex flex-col border-border/40 border-b last:border-b-0',
                    index === active && 'bg-muted/50',
                  )}
                >
                  <div className="flex items-center">
                    <button
                      type="button"
                      className="group/hit flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                      onClick={() => onPick(group.hit)}
                      onMouseEnter={() => setActiveIndex(index)}
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <PackageIcon className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-medium font-mono text-[13px]">
                            {group.hit.name}
                          </span>
                          {group.copies.length > 0 ? (
                            <Badge variant="outline" className="text-[10px]">
                              +{group.copies.length}
                            </Badge>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                          <FolderGit2Icon className="size-3 shrink-0" />
                          <span className="truncate">{group.hit.source}</span>
                          <span aria-hidden="true">·</span>
                          <span className="flex shrink-0 items-center gap-1 tabular-nums">
                            <DownloadIcon className="size-3" />
                            {formatInstalls(group.hit.installs)}
                          </span>
                        </span>
                      </span>
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/40 transition-transform group-hover/hit:translate-x-0.5" />
                    </button>
                    {group.copies.length > 0 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="mr-1.5 shrink-0 text-muted-foreground"
                        aria-label={`Show ${group.copies.length} other repositories with this skill`}
                        aria-expanded={open}
                        onClick={() => toggleCopies(group.hit.skillId)}
                      >
                        <ChevronDownIcon
                          className={cn('transition-transform', open && 'rotate-180')}
                        />
                      </Button>
                    ) : null}
                  </div>
                  {open ? (
                    <div className="mb-2 ml-[3.25rem] flex flex-col gap-0.5 border-border/60 border-l pl-3">
                      {group.copies.map((copy) => (
                        <button
                          key={copy.id}
                          type="button"
                          className="flex items-center justify-between gap-3 rounded px-1.5 py-1 text-left text-xs transition-colors hover:bg-muted"
                          onClick={() => onPick(copy)}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                            <FolderGit2Icon className="size-3 shrink-0" />
                            <span className="truncate">{copy.source}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums">
                            <DownloadIcon className="size-3" />
                            {formatInstalls(copy.installs)}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })
          : null}
      </div>
    </div>
  );
}

function SearchIntro({ onQuery }: { onQuery: (value: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
      <span className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <SearchIcon className="size-4" />
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="font-medium text-sm">Search the public skills registry</p>
        <p className="text-muted-foreground text-xs leading-relaxed">
          Every result shows its source repository and install count. Pick a skill to review it
          before anything is copied into this organization.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        {SUGGESTED_QUERIES.map((value) => (
          <button
            key={value}
            type="button"
            className="rounded-full border border-border px-2.5 py-0.5 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => onQuery(value)}
          >
            {value}
          </button>
        ))}
      </div>
    </div>
  );
}

function HitSkeletons() {
  return (
    <div className="flex flex-col gap-2 p-2.5">
      {[0, 1, 2, 3, 4].map((key) => (
        <div key={key} className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-lg" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-2.5 w-56" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface NoticeProps {
  tone: 'warning' | 'error';
  text: string;
  actionLabel: string;
  onAction: () => void;
}

function Notice({ tone, text, actionLabel, onAction }: NoticeProps) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs',
        tone === 'error'
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : 'border-warning/30 bg-warning/10 text-warning',
      )}
    >
      <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
      <p className="min-w-0 flex-1 leading-relaxed">{text}</p>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="h-6 shrink-0 px-1.5"
        onClick={onAction}
      >
        {actionLabel}
      </Button>
    </div>
  );
}
