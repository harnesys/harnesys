import type { DiscoverSkillsResponse, SkillCandidate, SkillSearchHit } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, FolderGit2Icon, SearchIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { findCandidateForHit } from '@/features/manage-org-skills/model/skill-registry';
import {
  discoverSkills,
  installSkills,
  orgSkillsQueryKey,
  skillSearchQuery,
} from '@/shared/api/org-skills';
import { useDebouncedValue } from '@/shared/lib/use-debounced-value';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';

interface BundleSkillInstallerProps {
  orgId: string;
  skillName: string;
  onInstalled: () => void;
  onCancel: () => void;
}

interface PickedSkill {
  hit: SkillSearchHit;
  revision: string;
  candidate: SkillCandidate | undefined;
}

export function BundleSkillInstaller({
  orgId,
  skillName,
  onInstalled,
  onCancel,
}: BundleSkillInstallerProps) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState(skillName);
  const [picked, setPicked] = useState<PickedSkill | null>(null);
  const debounced = useDebouncedValue(query, 250);
  const search = useQuery(skillSearchQuery(debounced));
  const discover = useMutation({
    mutationFn: (hit: SkillSearchHit) => discoverSkills(orgId, { url: hit.installUrl }),
    onSuccess: (result: DiscoverSkillsResponse, hit) => {
      setPicked({
        hit,
        revision: result.revision,
        candidate: findCandidateForHit(result.candidates, hit),
      });
    },
  });
  const install = useMutation({
    mutationFn: (input: PickedSkill) => {
      if (input.candidate === undefined) {
        throw new Error('skill not found in repository');
      }
      return installSkills(orgId, {
        url: input.hit.installUrl,
        revision: input.revision,
        selections: [input.candidate.subPath],
      });
    },
    onSuccess: async (result) => {
      if (result.conflicts.length > 0) {
        toast.add({
          title: 'Skill name conflicts with an existing skill',
          description: result.conflicts.join(', '),
        });
        return;
      }
      await queryClient.invalidateQueries({ queryKey: orgSkillsQueryKey(orgId) });
      toast.add({ title: 'Skill installed', description: skillName });
      onInstalled();
    },
    onError: (error) => {
      toast.add({ title: error instanceof Error ? error.message : 'Install failed' });
    },
  });
  const hits = (search.data?.results ?? []).filter((hit) => !hit.isDuplicate).slice(0, 8);

  if (picked) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/30 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-xs">{picked.hit.source}</span>
          <Button type="button" variant="ghost" size="xs" onClick={() => setPicked(null)}>
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>
        </div>
        {picked.candidate ? (
          <>
            <p className="font-medium text-xs">
              {picked.candidate.name}
              <span className="ml-2 font-mono font-normal text-[10px] text-muted-foreground">
                {picked.candidate.subPath}
              </span>
            </p>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {picked.candidate.description || 'No description.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onCancel}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={install.isPending}
                onClick={() => install.mutate(picked)}
              >
                {install.isPending ? 'Installing…' : `Install ${picked.candidate.name}`}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex items-start gap-2 text-warning text-xs">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
            <p>
              “{picked.hit.skillId}” was not found in {picked.hit.source}. Try another repository.
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/30 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-xs">Find “{skillName}” in the skills registry</p>
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <div className="relative flex items-center">
        <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search skills"
          aria-label="Search skills"
          className="h-7 pl-7 text-xs"
        />
      </div>
      {search.data?.degraded ? (
        <p className="text-warning text-xs">
          {search.data.hint ?? 'The skills registry is unavailable right now.'}
        </p>
      ) : null}
      {discover.isPending || search.isFetching ? (
        <div className="flex items-center gap-2 px-1 py-2 text-muted-foreground text-xs">
          <Spinner className="size-3.5" />
          {discover.isPending ? 'Scanning repository…' : 'Searching…'}
        </div>
      ) : null}
      {discover.isError ? (
        <p className="text-destructive text-xs">
          {discover.error instanceof Error ? discover.error.message : 'Repository scan failed.'}
        </p>
      ) : null}
      {!search.isFetching &&
      !discover.isPending &&
      hits.length === 0 &&
      query.trim().length >= 2 ? (
        <p className="text-muted-foreground text-xs">
          No registry results. Install the skill manually in Settings → Skills.
        </p>
      ) : null}
      {hits.length > 0 && !discover.isPending ? (
        <div className="flex max-h-44 flex-col overflow-y-auto rounded-md border border-border/60 bg-background/60">
          {hits.map((hit) => (
            <button
              key={hit.id}
              type="button"
              disabled={discover.isPending}
              className="flex items-center gap-2 border-border/40 border-b px-2 py-1.5 text-left last:border-b-0 hover:bg-muted/60 disabled:opacity-60"
              onClick={() => discover.mutate(hit)}
            >
              <FolderGit2Icon className="size-3 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{hit.name}</span>
              <span className="max-w-36 shrink-0 truncate text-[10px] text-muted-foreground">
                {hit.source}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
