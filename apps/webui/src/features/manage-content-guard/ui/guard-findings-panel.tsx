import type {
  GuardFinding,
  GuardFindingAction,
  GuardFindingsCounts,
  GuardSeam,
  GuardVerdictLabel,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { GuardFindingsFilter as FindingsFilter } from '@/shared/api';
import {
  clearGuardFindings,
  guardFindingsQuery,
  releaseGuardFinding,
  revokeGuardFinding,
} from '@/shared/api';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/ui/alert-dialog';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/shared/ui/select';
import {
  SettingsEmpty,
  SettingsErrorBanner,
  SettingsSection,
  SettingsWarnBanner,
} from '@/shared/ui/settings-kit';
import {
  ACTION_LABELS,
  ACTION_OPTIONS,
  LABEL_OPTIONS,
  LABEL_TEXT,
  SEAM_LABELS,
  SEAM_OPTIONS,
} from '../model/guard-findings-labels';
import { FindingsTable } from './guard-findings-table';

export function GuardFindingsPanel({
  orgId,
  enabled,
  hasDecisionModel,
}: {
  orgId: string;
  enabled: boolean;
  hasDecisionModel: boolean;
}) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<FindingsFilter>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const findings = useQuery(guardFindingsQuery(orgId, filter));
  const invalidate = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['content-guard', orgId] });
  };
  const release = useMutation({
    mutationFn: (findingId: string) => releaseGuardFinding(orgId, findingId),
    onSuccess: invalidate,
  });
  const revoke = useMutation({
    mutationFn: (findingId: string) => revokeGuardFinding(orgId, findingId),
    onSuccess: invalidate,
  });
  const clear = useMutation({
    mutationFn: () => clearGuardFindings(orgId),
    onSuccess: async () => {
      setExpanded(null);
      await invalidate();
    },
  });
  const counts = findings.data?.counts;

  return (
    <SettingsSection
      label="Findings"
      description="Every flagged, quarantined or skipped scan, newest first. Rows survive thread deletion; a run records one skipped row per seam and reason, not one per tool call."
      testId="content-guard-findings"
      actions={
        <ClearAction counts={counts} pending={clear.isPending} onClear={() => clear.mutate()} />
      }
    >
      <Counters counts={counts} />
      <Filters filter={filter} onChange={setFilter} />
      {findings.isError ? <SettingsErrorBanner message={findings.error.message} /> : null}
      {findings.data === undefined ? null : (
        <FindingsBody
          orgId={orgId}
          findings={findings.data.findings}
          expanded={expanded}
          enabled={enabled}
          hasDecisionModel={hasDecisionModel}
          pending={release.isPending || revoke.isPending}
          onToggle={(id) => setExpanded((current) => (current === id ? null : id))}
          onRelease={(id) => release.mutate(id)}
          onRevoke={(id) => revoke.mutate(id)}
        />
      )}
    </SettingsSection>
  );
}

function FindingsBody({
  orgId,
  findings,
  expanded,
  enabled,
  hasDecisionModel,
  pending,
  onToggle,
  onRelease,
  onRevoke,
}: {
  orgId: string;
  findings: readonly GuardFinding[];
  expanded: string | null;
  enabled: boolean;
  hasDecisionModel: boolean;
  pending: boolean;
  onToggle: (id: string) => void;
  onRelease: (id: string) => void;
  onRevoke: (id: string) => void;
}) {
  if (findings.length === 0) {
    return <EmptyFindings enabled={enabled} hasDecisionModel={hasDecisionModel} />;
  }
  return (
    <FindingsTable
      orgId={orgId}
      findings={findings}
      expanded={expanded}
      pending={pending}
      onToggle={onToggle}
      onRelease={onRelease}
      onRevoke={onRevoke}
    />
  );
}

function ClearAction({
  counts,
  pending,
  onClear,
}: {
  counts: GuardFindingsCounts | undefined;
  pending: boolean;
  onClear: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending || (counts?.total ?? 0) === 0}
          />
        }
      >
        Clear findings
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Clear the findings journal?</AlertDialogTitle>
          <AlertDialogDescription>
            Every finding for this organization is deleted. Released content stays released. The
            guard keeps working. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onClear}>Clear</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Counters({ counts }: { counts: GuardFindingsCounts | undefined }) {
  if (counts === undefined) {
    return null;
  }
  const chips: Array<{ label: string; value: number }> = [
    { label: '24h', value: counts.last24h },
    { label: '7d', value: counts.last7d },
    { label: 'flagged', value: counts.flagged },
    { label: 'quarantined', value: counts.quarantined },
    { label: 'released', value: counts.released },
    { label: 'skipped', value: counts.skipped },
  ];
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="content-guard-findings-counters">
      {chips.map((chip) => (
        <Badge key={chip.label} variant="secondary" className="gap-1 font-normal">
          <span className="tabular-nums">{chip.value}</span>
          <span className="text-muted-foreground">{chip.label}</span>
        </Badge>
      ))}
    </div>
  );
}

function Filters({
  filter,
  onChange,
}: {
  filter: FindingsFilter;
  onChange: (next: FindingsFilter) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <FilterSelect
        testId="content-guard-findings-seam"
        value={filter.seam ?? ''}
        options={SEAM_OPTIONS.map((seam) => ({
          value: seam,
          label: seam === '' ? 'All seams' : SEAM_LABELS[seam],
        }))}
        onChange={(value) => onChange({ ...filter, seam: value === '' ? undefined : value })}
      />
      <FilterSelect
        testId="content-guard-findings-action"
        value={filter.action ?? ''}
        options={ACTION_OPTIONS.map((action) => ({
          value: action,
          label: action === '' ? 'All actions' : ACTION_LABELS[action],
        }))}
        onChange={(value) => onChange({ ...filter, action: value === '' ? undefined : value })}
      />
      <FilterSelect
        testId="content-guard-findings-label"
        value={filter.label ?? ''}
        options={LABEL_OPTIONS.map((label) => ({
          value: label,
          label: label === '' ? 'All labels' : LABEL_TEXT[label],
        }))}
        onChange={(value) => onChange({ ...filter, label: value === '' ? undefined : value })}
      />
    </div>
  );
}

function FilterSelect<T extends GuardSeam | GuardFindingAction | GuardVerdictLabel | ''>({
  testId,
  value,
  options,
  onChange,
}: {
  testId: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.value === value);
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger className="w-44" data-testid={testId}>
        <span className="truncate">{current?.label ?? value}</span>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function EmptyFindings({
  enabled,
  hasDecisionModel,
}: {
  enabled: boolean;
  hasDecisionModel: boolean;
}) {
  if (!enabled) {
    return (
      <SettingsEmpty
        title="The guard is off"
        description="Turn on Enable content guard above; until then nothing is screened and nothing is recorded."
        testId="content-guard-findings-empty-disabled"
      />
    );
  }
  if (!hasDecisionModel) {
    return (
      <SettingsWarnBanner title="No scans yet, because no Decision-kind model is attached">
        Each scan needs a Decision model. Attach one in Settings → Integrations → Providers; skipped
        scans appear here with reason no_model.
      </SettingsWarnBanner>
    );
  }
  return (
    <SettingsEmpty
      title="No findings yet"
      description="Nothing suspicious has been scanned in this organization. Flagged, quarantined and skipped scans show up here."
      testId="content-guard-findings-empty"
    />
  );
}
