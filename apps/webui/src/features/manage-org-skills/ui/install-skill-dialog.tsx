import type {
  DiscoverSkillsResponse,
  InstallSkillsBody,
  SkillSearchHit,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderGit2Icon, SearchIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import {
  discoverSkills,
  installSkills,
  orgSkillsQueryKey,
  skillSearchQuery,
} from '@/shared/api/org-skills';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { toast } from '@/shared/ui/toast';
import type { InstallSkillStepValues } from '../model/install-skill-form';
import {
  findCandidateForHit,
  isSearchableQuery,
  type SkillSortMode,
} from '../model/skill-registry';
import { SkillRegistrySearch } from './skill-registry-search';
import { SkillRepoReview } from './skill-repo-review';
import { SkillRepoUrlForm } from './skill-repo-url-form';

const SEARCH_DEBOUNCE_MS = 250;

type SkillSourceTab = 'registry' | 'url';

interface ScanTarget {
  url: string;
  ref?: string;
  hit?: SkillSearchHit;
}

interface InstallSkillDialogData {
  orgId: string;
  initialQuery?: string;
}

export function InstallSkillDialog({
  onResolve,
  data,
}: DialogComponentProps<boolean, InstallSkillDialogData>) {
  const orgId = data?.orgId ?? '';
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<SkillSourceTab>('registry');
  const [query, setQuery] = useState(data?.initialQuery ?? '');
  const [sort, setSort] = useState<SkillSortMode>('relevance');
  const [target, setTarget] = useState<ScanTarget | null>(null);
  const [discovery, setDiscovery] = useState<DiscoverSkillsResponse | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const search = useQuery(skillSearchQuery(debouncedQuery));

  const discover = useMutation({
    mutationFn: (scan: ScanTarget) =>
      discoverSkills(orgId, scan.ref ? { url: scan.url, ref: scan.ref } : { url: scan.url }),
    onSuccess: (result, scan) => {
      setDiscovery(result);
      const picked = scan.hit ? findCandidateForHit(result.candidates, scan.hit) : undefined;
      setSelected(picked ? new Set([picked.subPath]) : new Set());
    },
  });

  const install = useMutation({
    mutationFn: (body: InstallSkillsBody) => installSkills(orgId, body),
    onSuccess: (result) => {
      if (result.conflicts.length > 0) {
        toast.add({
          title: 'Name conflicts with existing skills',
          description: result.conflicts.join(', '),
        });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: orgSkillsQueryKey(orgId) });
      toast.add({
        title:
          result.installed.length === 1
            ? 'Skill installed'
            : `Installed ${result.installed.length} skills`,
      });
      onResolve?.(true);
    },
    onError: (error) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Install failed',
      });
    },
  });

  const startScan = (scan: ScanTarget) => {
    setDiscovery(null);
    setTarget(scan);
    discover.mutate(scan);
  };

  const backToSource = () => {
    setDiscovery(null);
    setTarget(null);
    discover.reset();
  };

  const toggleCandidate = (subPath: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(subPath);
      } else {
        next.delete(subPath);
      }
      return next;
    });
  };

  const selectAll = (checked: boolean) => {
    if (!discovery) {
      return;
    }
    const picked = target?.hit ? findCandidateForHit(discovery.candidates, target.hit) : undefined;
    if (!checked) {
      setSelected(picked ? new Set([picked.subPath]) : new Set());
      return;
    }
    setSelected(
      new Set(
        discovery.candidates
          .filter((candidate) => !candidate.invalidReason)
          .map((candidate) => candidate.subPath),
      ),
    );
  };

  const submitInstall = () => {
    if (!target || !discovery) {
      return;
    }
    install.mutate({
      url: target.url,
      ...(target.ref ? { ref: target.ref } : {}),
      revision: discovery.revision,
      selections: [...selected],
    });
  };

  if (target) {
    const label = sourceLabel(target);
    if (discovery) {
      return (
        <SkillRepoReview
          sourceLabel={label}
          revision={discovery.revision}
          {...(target.hit ? { hit: target.hit } : {})}
          candidates={discovery.candidates}
          selected={selected}
          diagnostics={discovery.diagnostics}
          installing={install.isPending}
          onToggle={toggleCandidate}
          onSelectAll={selectAll}
          onBack={backToSource}
          onInstall={submitInstall}
        />
      );
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {discover.isError ? (
          <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
            <div className="flex items-start gap-2 text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              <div className="flex flex-col gap-1">
                <p className="font-medium text-sm">Could not scan {label}</p>
                <p className="text-xs leading-relaxed">
                  {errorMessage(discover.error, 'The repository could not be cloned or read.')}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={backToSource}>
                Change source
              </Button>
              <Button type="button" onClick={() => discover.mutate(target)}>
                Try again
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border/60 px-6 py-10 text-center">
            <Spinner className="size-5 text-muted-foreground" />
            <p className="mt-1 font-medium text-sm">Scanning {label}…</p>
            <p className="max-w-sm text-muted-foreground text-xs leading-relaxed">
              Cloning the repository and reading SKILL.md files. Nothing is installed until you pick
              the skills to copy.
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 text-muted-foreground"
              onClick={backToSource}
            >
              Cancel
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === 'registry' || value === 'url') {
            setTab(value);
          }
        }}
      >
        <TabsList className="self-start">
          <TabsTrigger value="registry">
            <SearchIcon data-icon="inline-start" />
            Registry
          </TabsTrigger>
          <TabsTrigger value="url">
            <FolderGit2Icon data-icon="inline-start" />
            Git URL
          </TabsTrigger>
        </TabsList>
        <TabsContent value="registry">
          <SkillRegistrySearch
            query={query}
            onQueryChange={setQuery}
            sort={sort}
            onSortChange={setSort}
            hits={search.data?.results ?? []}
            pending={isSearchableQuery(debouncedQuery) && search.isFetching}
            errorText={search.isError ? errorMessage(search.error) : ''}
            degradedHint={
              search.data?.degraded
                ? (search.data.hint ?? 'The skills registry is unavailable right now.')
                : ''
            }
            onRetry={() => {
              void search.refetch();
            }}
            onPick={(hit) => startScan({ url: hit.installUrl, hit })}
            onUseGitUrl={() => setTab('url')}
          />
        </TabsContent>
        <TabsContent value="url">
          <SkillRepoUrlForm
            pending={discover.isPending}
            onCancel={() => onResolve?.()}
            onScan={(values: InstallSkillStepValues) =>
              startScan({
                url: values.url,
                ...(values.ref ? { ref: values.ref } : {}),
              })
            }
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function sourceLabel(target: ScanTarget): string {
  if (target.hit) {
    return target.hit.source;
  }
  return target.url.replace(/^https?:\/\//, '').replace(/\.git$/, '');
}

function errorMessage(error: unknown, fallback = 'The skills registry request failed.'): string {
  return error instanceof Error ? error.message : fallback;
}

export function openInstallSkillDialog(orgId: string, options: { initialQuery?: string } = {}) {
  return dialog.open<boolean, InstallSkillDialogData>(InstallSkillDialog, {
    title: 'Install skills',
    description:
      'Browse the public skills registry or paste a git repository, then pick the skills to copy into this organization.',
    className: 'sm:max-w-2xl',
    testId: 'install-skill-dialog',
    data: {
      orgId,
      ...(options.initialQuery !== undefined ? { initialQuery: options.initialQuery } : {}),
    },
  });
}
