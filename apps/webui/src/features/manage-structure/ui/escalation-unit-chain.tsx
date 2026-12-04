import type { DepartmentChainStatus } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { ActorAvatar } from '@/entities/actor';
import { departmentChainQuery } from '@/shared/api/departments';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';

export function EscalationUnitChain({
  orgId,
  departmentId,
  unitName,
}: {
  orgId: string;
  departmentId: string;
  unitName: string;
}) {
  const chain = useQuery({
    ...departmentChainQuery(orgId, departmentId, 'accountable'),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  return (
    <div className="flex flex-col gap-2" data-testid="escalation-unit-chain">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <p className="font-medium text-sm">Accountability chain</p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            Lead resolution for {unitName}, used by subject-lead and lead-chain targets.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={chain.isFetching}
          onClick={() => void chain.refetch()}
        >
          <RefreshCwIcon />
          Refresh
        </Button>
      </div>
      {chain.isPending ? <p className="text-muted-foreground text-xs">Resolving chain...</p> : null}
      {chain.isError ? (
        <SettingsErrorBanner
          message={
            chain.error instanceof Error ? chain.error.message : 'Could not resolve the chain'
          }
          onRetry={() => void chain.refetch()}
          testId="escalation-unit-chain-error"
        />
      ) : null}
      {chain.data ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Resolved lead</span>
            {chain.data.resolved ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <ActorAvatar actor={chain.data.resolved} size="xs" />
                <span className="truncate text-xs">{chain.data.resolved.displayName}</span>
                <span className="text-[10px] text-muted-foreground">
                  {chain.data.resolved.kind === 'agent' ? 'agent' : 'person'}
                </span>
              </span>
            ) : (
              <span className="text-status-warn text-xs">
                Nobody resolves; set an active lead or deputy.
              </span>
            )}
          </div>
          <ol className="flex flex-col gap-1">
            {chain.data.steps.map((step) => (
              <li
                key={`${step.unit.id}:${step.status}`}
                className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-md border border-border/40 px-2 py-1"
              >
                <span className="text-xs">{step.unit.name}</span>
                <span className="text-[10px] text-muted-foreground">
                  {step.lead ? `Lead: ${step.lead.displayName}` : 'No lead'}
                  {step.deputy ? ` · Deputy: ${step.deputy.displayName}` : ''}
                </span>
                <RowChip tone={chainStatusTone(step.status)}>
                  {chainStatusLabel(step.status)}
                </RowChip>
              </li>
            ))}
          </ol>
          {chain.data.issues.length > 0 ? (
            <SettingsWarnBanner title="Chain issues" testId="escalation-unit-chain-issues">
              <ul className="flex list-disc flex-col gap-0.5 pl-4">
                {chain.data.issues.map((issue) => (
                  <li key={`${issue.code}:${issue.departmentId}`}>{issue.message}</li>
                ))}
              </ul>
            </SettingsWarnBanner>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function chainStatusTone(status: DepartmentChainStatus): 'ok' | 'warn' | 'danger' {
  switch (status) {
    case 'active':
      return 'ok';
    case 'leaderless':
      return 'warn';
    case 'departed-lead':
    case 'cycle':
      return 'danger';
  }
}

function chainStatusLabel(status: DepartmentChainStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'leaderless':
      return 'Leaderless';
    case 'departed-lead':
      return 'Departed lead';
    case 'cycle':
      return 'Cycle';
  }
}
