import type { DepartmentChainMode, DepartmentChainStatus } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import { departmentKindLabel } from '@/entities/department';
import { departmentChainQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';

const CHAIN_MODES: readonly { value: DepartmentChainMode; label: string }[] = [
  { value: 'accountable', label: 'Accountable' },
  { value: 'any', label: 'Any lead' },
];

export function DepartmentChainPreview({
  orgId,
  departmentId,
}: {
  orgId: string;
  departmentId: string;
}) {
  const [mode, setMode] = useState<DepartmentChainMode>('accountable');
  const query = useQuery(departmentChainQuery(orgId, departmentId, mode));
  return (
    <div className="flex flex-col gap-2" data-testid="structure-chain-preview">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-sm">Chain preview</p>
        <div className="flex items-center gap-1">
          {CHAIN_MODES.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="xs"
              variant={mode === option.value ? 'secondary' : 'ghost'}
              onClick={() => setMode(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground leading-snug">
        Accountable skips agent leads and resolves the nearest active person; any lead accepts the
        first active lead or deputy of either kind.
      </p>
      {query.isPending ? <p className="text-muted-foreground text-xs">Resolving chain...</p> : null}
      {query.isError ? (
        <SettingsErrorBanner
          message={
            query.error instanceof Error ? query.error.message : 'Could not resolve the chain'
          }
          onRetry={() => void query.refetch()}
          testId="structure-chain-error"
        />
      ) : null}
      {query.data ? (
        <div className="flex flex-col gap-2">
          <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-2">
            <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
              Resolved
            </p>
            {query.data.resolved ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <ActorAvatar actor={query.data.resolved} size="sm" />
                <span className="truncate text-sm">{query.data.resolved.displayName}</span>
                <RowChip tone={query.data.resolved.kind === 'agent' ? 'info' : 'neutral'}>
                  {query.data.resolved.kind === 'agent' ? 'Agent' : 'Person'}
                </RowChip>
              </span>
            ) : (
              <p className="text-status-warn text-xs">
                Nobody resolves for this mode. Set an active lead or deputy.
              </p>
            )}
          </div>
          <ol className="flex flex-col gap-1">
            {query.data.steps.map((step) => (
              <li
                key={`${step.unit.id}:${step.status}`}
                className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/40 px-2 py-1.5"
              >
                <span className="font-medium text-xs">{step.unit.name}</span>
                <RowChip tone="neutral">{departmentKindLabel(step.unit.kind)}</RowChip>
                <span className="text-[11px] text-muted-foreground">
                  {step.lead ? `Lead: ${step.lead.displayName} (${step.lead.kind})` : 'No lead'}
                  {step.deputy ? ` · Deputy: ${step.deputy.displayName}` : ''}
                </span>
                <RowChip tone={chainStatusTone(step.status)}>
                  {chainStatusLabel(step.status)}
                </RowChip>
              </li>
            ))}
          </ol>
          {query.data.issues.length > 0 ? (
            <SettingsWarnBanner
              title={
                query.data.issues.length === 1
                  ? '1 chain issue'
                  : `${query.data.issues.length} chain issues`
              }
              testId="structure-chain-issues"
            >
              <ul className="flex list-disc flex-col gap-0.5 pl-4">
                {query.data.issues.map((issue) => (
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
