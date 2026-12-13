import type { CapacityEntry } from '@harnesys/contracts';
import { PencilIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { limitOwnerTarget, openAgentLimitEditor } from '../model/limit-owner';

export function LimitRow({
  orgId,
  entry,
  depth,
  withQueued,
}: {
  orgId: string;
  entry: CapacityEntry;
  depth: 0 | 1;
  withQueued: boolean;
}) {
  return (
    <tr
      className="border-b last:border-b-0"
      data-testid={`limits-row-${entry.scopeKind}-${entry.scopeId}`}
    >
      <td className="px-3 py-2">
        <span
          className={
            depth === 1 ? 'flex min-w-0 items-center gap-2 pl-4' : 'flex min-w-0 items-center gap-2'
          }
        >
          <span className="truncate">{entry.scopeLabel}</span>
          {entry.overLimit && entry.limit !== null ? (
            <Badge variant="outline" className="shrink-0 bg-status-warn/15 text-status-warn">
              {entry.usage > entry.limit ? 'Over limit' : 'At limit'}
            </Badge>
          ) : null}
        </span>
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
        {entry.limit === null ? (
          <span className="font-sans text-muted-foreground">No limit</span>
        ) : (
          entry.limit
        )}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">{entry.usage}</td>
      {withQueued ? (
        <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
          {entry.scopeKind === 'organization' ? (
            entry.queued
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
      ) : null}
      <td className="px-3 py-2">
        <LimitOwnerAction orgId={orgId} entry={entry} />
      </td>
    </tr>
  );
}

function LimitOwnerAction({ orgId, entry }: { orgId: string; entry: CapacityEntry }) {
  const target = limitOwnerTarget(orgId, entry);
  const testId = `limits-edit-${entry.scopeKind}-${entry.scopeId}`;
  if (target.kind === 'agent') {
    return (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="gap-1 text-muted-foreground hover:text-foreground"
        title={`Edit the concurrency limit for ${entry.scopeLabel}`}
        data-testid={testId}
        onClick={() => void openAgentLimitEditor(orgId, target.agentId)}
      >
        <PencilIcon className="size-3" />
        {target.label}
      </Button>
    );
  }
  return (
    <Link
      to={target.to}
      className="inline-flex items-center gap-1 text-primary text-xs hover:underline"
      title={`Edit the concurrency limit for ${entry.scopeLabel}`}
      data-testid={testId}
    >
      <PencilIcon className="size-3" />
      {target.label}
    </Link>
  );
}
