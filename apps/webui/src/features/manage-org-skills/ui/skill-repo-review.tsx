import type { SkillCandidate, SkillSearchHit } from '@harnesys/contracts';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  DownloadIcon,
  FolderGit2Icon,
  InfoIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { DialogFooter } from '@/shared/ui/dialog';
import { findCandidateForHit, formatInstalls, shortRevision } from '../model/skill-registry';

export interface SkillRepoDiagnostic {
  subPath: string;
  reason: string;
}

interface SkillRepoReviewProps {
  sourceLabel: string;
  revision: string;
  hit?: SkillSearchHit;
  candidates: ReadonlyArray<SkillCandidate>;
  selected: ReadonlySet<string>;
  diagnostics: ReadonlyArray<SkillRepoDiagnostic>;
  installing: boolean;
  onToggle: (subPath: string, checked: boolean) => void;
  onSelectAll: (checked: boolean) => void;
  onBack: () => void;
  onInstall: () => void;
}
export function SkillRepoReview({
  sourceLabel,
  revision,
  hit,
  candidates,
  selected,
  diagnostics,
  installing,
  onToggle,
  onSelectAll,
  onBack,
  onInstall,
}: SkillRepoReviewProps) {
  const picked = hit ? findCandidateForHit(candidates, hit) : undefined;
  const rest = candidates.filter((candidate) => candidate.subPath !== picked?.subPath);
  const container = rest.filter((candidate) => !candidate.outsideContainer);
  const outside = rest.filter((candidate) => candidate.outsideContainer);
  const selectable = rest.filter((candidate) => !candidate.invalidReason);
  const allSelected =
    selectable.length > 0 && selectable.every((candidate) => selected.has(candidate.subPath));

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5">
        <FolderGit2Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-mono text-xs">{sourceLabel}</span>
        <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
          {shortRevision(revision)}
        </Badge>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto shrink-0 text-muted-foreground"
          onClick={onBack}
        >
          <ArrowLeftIcon data-icon="inline-start" />
          Change source
        </Button>
      </div>

      {picked ? (
        <PickedSkillCard
          candidate={picked}
          hit={hit}
          checked={selected.has(picked.subPath)}
          onToggle={(checked) => onToggle(picked.subPath, checked)}
        />
      ) : null}
      {hit && !picked ? (
        <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-2 text-warning text-xs">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <p className="leading-relaxed">
            “{hit.skillId}” is not part of {sourceLabel} at this revision. Pick a skill below or go
            back and choose another repository.
          </p>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {container.length > 0 ? (
          <CandidateSection
            title={picked ? 'More skills in this repository' : 'Skills in this repository'}
            candidates={container}
            selected={selected}
            onToggle={onToggle}
            action={
              selectable.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground"
                  onClick={() => onSelectAll(!allSelected)}
                >
                  {allSelected ? 'Clear all' : 'Select all'}
                </Button>
              ) : null
            }
          />
        ) : null}
        {outside.length > 0 ? (
          <CandidateSection
            title="Outside standard skill directories"
            candidates={outside}
            selected={selected}
            onToggle={onToggle}
          />
        ) : null}
        {container.length === 0 && outside.length === 0 ? (
          <p className="flex items-center gap-2 px-1 py-3 text-muted-foreground text-xs">
            <InfoIcon className="size-3.5" />
            This repository has no other installable skills.
          </p>
        ) : null}
      </div>

      {diagnostics.length > 0 ? (
        <Collapsible>
          <CollapsibleTrigger className="flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground">
            <ChevronDownIcon className="size-3.5" />
            {diagnostics.length} entr{diagnostics.length === 1 ? 'y' : 'ies'} skipped while scanning
          </CollapsibleTrigger>
          <CollapsibleContent className="flex max-h-32 flex-col gap-1 overflow-y-auto pt-1.5 pl-4">
            {diagnostics.map((diagnostic) => (
              <p key={diagnostic.subPath} className="font-mono text-[10px] text-muted-foreground">
                {diagnostic.subPath} — {diagnostic.reason}
              </p>
            ))}
          </CollapsibleContent>
        </Collapsible>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" disabled={installing} onClick={onBack}>
          Back
        </Button>
        <Button type="button" disabled={selected.size < 1 || installing} onClick={onInstall}>
          {installing
            ? 'Installing…'
            : `Install ${selected.size} skill${selected.size === 1 ? '' : 's'}`}
        </Button>
      </DialogFooter>
    </div>
  );
}

interface PickedSkillCardProps {
  candidate: SkillCandidate;
  hit?: SkillSearchHit;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}

function PickedSkillCard({ candidate, hit, checked, onToggle }: PickedSkillCardProps) {
  return (
    <div className="rounded-xl border border-live/40 bg-live/5 px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <Checkbox
          checked={checked}
          className="mt-0.5"
          aria-label={`Select ${candidate.name}`}
          onCheckedChange={(value) => onToggle(value === true)}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium font-mono text-sm">{candidate.name}</span>
            {hit ? (
              <span className="flex items-center gap-1 text-muted-foreground text-xs tabular-nums">
                <DownloadIcon className="size-3" />
                {formatInstalls(hit.installs)} installs
              </span>
            ) : null}
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {candidate.description || 'No description provided by this skill.'}
          </p>
          <p className="truncate font-mono text-[10px] text-muted-foreground/70">
            {candidate.subPath}
          </p>
        </div>
      </div>
    </div>
  );
}

interface CandidateSectionProps {
  title: string;
  candidates: ReadonlyArray<SkillCandidate>;
  selected: ReadonlySet<string>;
  onToggle: (subPath: string, checked: boolean) => void;
  action?: ReactNode;
}

function CandidateSection({
  title,
  candidates,
  selected,
  onToggle,
  action,
}: CandidateSectionProps) {
  return (
    <div className="mb-2 flex flex-col">
      <div className="flex items-center justify-between gap-2 px-1 py-1">
        <p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          {title} <span className="tabular-nums">({candidates.length})</span>
        </p>
        {action}
      </div>
      <div className="divide-y divide-border/30 rounded-lg border border-border/50">
        {candidates.map((candidate) => (
          <CandidateRow
            key={candidate.subPath}
            candidate={candidate}
            checked={selected.has(candidate.subPath)}
            onToggle={(checked) => onToggle(candidate.subPath, checked)}
          />
        ))}
      </div>
    </div>
  );
}

interface CandidateRowProps {
  candidate: SkillCandidate;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}

function CandidateRow({ candidate, checked, onToggle }: CandidateRowProps) {
  const disabled = Boolean(candidate.invalidReason);
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 px-2.5 py-2 transition-colors',
        disabled ? 'opacity-60' : 'hover:bg-muted/40',
      )}
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        className="mt-0.5"
        aria-label={`Select ${candidate.name}`}
        onCheckedChange={(value) => onToggle(value === true)}
      />
      <button
        type="button"
        disabled={disabled}
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-0.5 text-left',
          disabled ? 'cursor-default' : 'cursor-pointer',
        )}
        onClick={() => onToggle(!checked)}
      >
        <span className="flex items-center gap-2">
          <span className="truncate font-mono text-[13px]">{candidate.name}</span>
          {candidate.invalidReason ? (
            <Badge variant="destructive" className="text-[10px]">
              {candidate.invalidReason}
            </Badge>
          ) : null}
        </span>
        <span className="line-clamp-2 text-muted-foreground text-xs leading-relaxed">
          {candidate.description || 'No description provided.'}
        </span>
        <span className="truncate font-mono text-[10px] text-muted-foreground/70">
          {candidate.subPath}
        </span>
      </button>
    </div>
  );
}
