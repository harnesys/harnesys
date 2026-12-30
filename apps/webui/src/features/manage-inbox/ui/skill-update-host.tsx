import type { SkillProposal, SkillProposalContent } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { inboxScopeKey } from '@/shared/api/inbox';
import { orgSkillsQueryKey } from '@/shared/api/org-skills';
import {
  approveSkillProposal,
  rejectSkillProposal,
  skillProposalQuery,
  skillProposalsQueryKey,
} from '@/shared/api/skill-proposals';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { LineDiffView } from '@/shared/ui/line-diff-view';
import { Skeleton } from '@/shared/ui/skeleton';
import { toast } from '@/shared/ui/toast';

export function SkillUpdateHost({
  orgId,
  proposalId,
  onClose,
}: {
  orgId: string;
  proposalId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const query = useQuery(skillProposalQuery(orgId, proposalId));
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') =>
      decision === 'approve'
        ? approveSkillProposal(orgId, proposalId)
        : rejectSkillProposal(orgId, proposalId, note.trim() ? { note: note.trim() } : {}),
    onSuccess: async (_result, decision) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: inboxScopeKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: orgSkillsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: skillProposalsQueryKey(orgId) }),
      ]);
      toast.add({
        title: decision === 'approve' ? 'Skill update applied' : 'Skill update rejected',
      });
      onClose();
    },
    onError: (error) =>
      toast.add({
        title: 'Could not decide the proposal',
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-2" data-testid="inbox-skill-update-loading">
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12px] text-destructive leading-relaxed">
        {query.error instanceof Error
          ? query.error.message
          : 'Skill update proposal could not be loaded.'}
      </p>
    );
  }
  const proposal = query.data.proposal;
  const busy = decide.isPending;
  const pending = proposal.status === 'pending';
  return (
    <div className="flex flex-col gap-3" data-testid="inbox-skill-update">
      <div className="flex flex-col gap-1 rounded-md border bg-muted/20 px-3 py-2">
        <span className="font-mono text-xs">{proposal.skillName}</span>
        <span className="text-[12px] text-muted-foreground leading-snug">
          {proposal.rationale || 'No rationale provided.'}
        </span>
        <span className="font-mono text-[10px] text-muted-foreground/70">
          {proposal.author} · {relativeTimeText(proposal.createdAt)}
          {proposal.baseVersion !== null ? ` · based on v${proposal.baseVersion}` : ''}
        </span>
      </div>
      <ProposalDiff proposal={proposal} />
      {pending ? (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={`skill-update-note-${proposal.id}`} className="text-xs">
              Reject note (optional)
            </label>
            <input
              id={`skill-update-note-${proposal.id}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="h-8 rounded-md border bg-background px-2 text-xs"
              placeholder="Why this change should not be applied"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => decide.mutate('reject')}
              data-testid="inbox-skill-update-reject"
            >
              <XIcon data-icon="inline-start" />
              {decide.isPending && decide.variables === 'reject' ? 'Rejecting…' : 'Reject'}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => decide.mutate('approve')}
              data-testid="inbox-skill-update-approve"
            >
              <CheckIcon data-icon="inline-start" />
              {decide.isPending && decide.variables === 'approve'
                ? 'Applying…'
                : 'Approve & save version'}
            </Button>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground text-xs">
          {proposal.status === 'approved'
            ? `Approved${proposal.appliedVersion !== null ? ` as v${proposal.appliedVersion}` : ''}.`
            : 'Rejected.'}
        </p>
      )}
    </div>
  );
}

function ProposalDiff({ proposal }: { proposal: SkillProposal }) {
  const proposed: SkillProposalContent = proposal.proposed;
  const sections: { label: string; before: string; after: string }[] = [];
  if (proposed.description !== undefined && proposed.description !== proposal.base.description) {
    sections.push({
      label: 'Description',
      before: proposal.base.description,
      after: proposed.description,
    });
  }
  const beforeWhen = proposal.base.whenToUse ?? '';
  const afterWhen = proposed.whenToUse ?? beforeWhen;
  if (afterWhen !== beforeWhen) {
    sections.push({ label: 'When to use', before: beforeWhen, after: afterWhen });
  }
  if (proposed.instructions !== undefined) {
    sections.push({
      label: 'Instructions',
      before: proposal.base.instructions,
      after: proposed.instructions,
    });
  }
  if (proposed.files !== undefined) {
    const beforeFiles = new Map(proposal.base.files.map((file) => [file.path, file.content]));
    const afterFiles = new Map(proposed.files.map((file) => [file.path, file.content]));
    for (const path of [...new Set([...beforeFiles.keys(), ...afterFiles.keys()])].sort()) {
      const left = beforeFiles.get(path) ?? '';
      const right = afterFiles.get(path) ?? '';
      if (left !== right) {
        sections.push({ label: `File ${path}`, before: left, after: right });
      }
    }
  }
  if (sections.length === 0) {
    return <p className="text-muted-foreground text-xs">No textual changes.</p>;
  }
  return (
    <div className="flex flex-col gap-2" data-testid="inbox-skill-update-diff">
      {sections.map((section) => (
        <div key={section.label} className="flex flex-col gap-1">
          <span className="font-medium text-[11px]">{section.label}</span>
          <LineDiffView before={section.before} after={section.after} className="max-h-56" />
        </div>
      ))}
    </div>
  );
}
