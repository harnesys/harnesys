import type { ApprovalOption } from '@harnesys/contracts';
import { agentChangeSummaryLines } from '@harnesys/studio-shared';
import { useState } from 'react';
import { useAgentStore } from '@/entities/agent';
import type { InboxApprovalRecord } from '@/entities/approval';
import { ApprovalButtons } from '@/entities/approval';
import { useApprovalDecide } from '@/features/manage-inbox/model/use-approvals';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { InputGroupAddon, InputGroupTextarea } from '@/shared/ui/input-group';
import { HitlShell } from './hitl-shell';

export function AgentChangePromptCard({ approval }: { approval: InboxApprovalRecord }) {
  const decide = useApprovalDecide();
  const [note, setNote] = useState('');
  const timeZone = useOrgTimeZone();
  const agentName = useAgentStore((state) =>
    state.items.find((agent) => agent.id === approval.agentId),
  )?.name;
  const change = approval.context.change;
  const lines = change === undefined ? [] : agentChangeSummaryLines(change.diff);
  const kind = changeKindOf(change?.diff);
  const decideWith = (decision: ApprovalOption) => {
    decide.mutate({
      approval,
      body: {
        decision,
        surface: 'web',
        ...(note.trim() === '' ? {} : { note: note.trim() }),
      },
    });
    setNote('');
  };
  return (
    <HitlShell>
      <div className="flex flex-col gap-1.5 px-3 pt-2.5">
        <p className="font-medium text-sm">{kind.title}</p>
        <p className="text-[11px] text-muted-foreground">
          {agentName ?? `${approval.agentId.slice(0, 8)}…`}
          {change === undefined ? '' : ` · expires ${formatDayTime(change.expiresAt, timeZone)}`}
        </p>
        {lines.length > 0 ? (
          <div className="flex flex-col gap-1">
            {lines.map((line) => (
              <div key={line.label} className="flex min-w-0 items-baseline gap-2">
                <span className="w-24 shrink-0 text-[10px] text-muted-foreground uppercase">
                  {line.label}
                </span>
                <span className="min-w-0 break-words font-mono text-[11px]">{line.value}</span>
              </div>
            ))}
          </div>
        ) : null}
        {change?.reason ? (
          <p className="whitespace-pre-wrap break-words text-[11px] text-muted-foreground">
            {change.reason}
          </p>
        ) : null}
        <p className="text-[11px] text-muted-foreground">Nothing changes unless you approve.</p>
      </div>
      <InputGroupTextarea
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="Deny reason (optional)"
        disabled={decide.isPending}
        rows={1}
        className="min-h-0 py-1.5 text-sm"
      />
      <InputGroupAddon align="block-end" className="px-2 pb-2">
        <ApprovalButtons
          busy={decide.isPending}
          onDeny={() => decideWith('deny')}
          onAlwaysAllow={() => decideWith('approve')}
          alwaysAllowDisabled={false}
          alwaysAllowLabel="Approve"
        />
      </InputGroupAddon>
    </HitlShell>
  );
}

function changeKindOf(diff: Record<string, unknown> | undefined): { title: string } {
  const keys = diff === undefined ? [] : Object.keys(diff);
  if (keys.length === 1 && keys[0] === 'runMode') {
    return { title: 'Switch thread mode?' };
  }
  if (keys.length === 1 && keys[0] === 'workspace') {
    return { title: 'Move thread workspace?' };
  }
  return { title: 'Approve agent change?' };
}
