import type { SkillProposal, SkillProposalStatus } from '@harnesys/contracts';
import { relativeTimeText } from '@/shared/lib/relative-time';

function proposalStatusClass(status: SkillProposalStatus): string {
  if (status === 'rejected') {
    return 'rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] text-destructive';
  }
  if (status === 'approved') {
    return 'rounded bg-status-ok/15 px-1.5 py-0.5 font-mono text-[10px] text-status-ok';
  }
  return 'rounded bg-status-warn/15 px-1.5 py-0.5 font-mono text-[10px] text-status-warn';
}

export function SkillProposalHistory({ proposals }: { proposals: SkillProposal[] }) {
  if (proposals.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1" data-testid="skill-proposal-history">
      <span className="font-medium text-xs">Proposals</span>
      <ul className="flex flex-col gap-1.5">
        {proposals.map((proposal) => (
          <li
            key={proposal.id}
            className="flex flex-col gap-1 rounded-lg border px-2.5 py-2"
            data-testid={`skill-proposal-history-${proposal.status}`}
          >
            <span className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className={proposalStatusClass(proposal.status)}>{proposal.status}</span>
              <span className="text-muted-foreground">
                {proposal.author} · {relativeTimeText(proposal.createdAt)}
                {proposal.appliedVersion !== null ? ` · v${proposal.appliedVersion}` : ''}
              </span>
            </span>
            {proposal.rationale ? (
              <span className="text-muted-foreground text-xs leading-snug">
                Rationale: {proposal.rationale}
              </span>
            ) : null}
            {proposal.decidedNote ? (
              <span className="text-xs leading-snug">
                Owner comment: <span className="text-foreground">{proposal.decidedNote}</span>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
