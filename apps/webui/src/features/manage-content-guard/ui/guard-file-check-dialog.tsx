import type { GuardInspection, GuardSkipReason, GuardVerdictLabel } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlertIcon, ShieldCheckIcon } from 'lucide-react';
import { scanContentGuard } from '@/shared/api/content-guard';
import { readProjectFileText } from '@/shared/api/files';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Badge } from '@/shared/ui/badge';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Spinner } from '@/shared/ui/spinner';
import { LABEL_TEXT } from '../model/guard-findings-labels';

export interface GuardFileCheckSeed {
  orgId: string;
  projectId: string;
  filePath: string;
  worktreeId?: string;
}

const SKIP_TEXT: Record<GuardSkipReason, string> = {
  seam_off: 'The tool_output seam is disabled, so file checks are not screened.',
  no_model: 'No Decision-kind model is attached, so the check could not ask a model.',
  budget: 'The guard budget for today is exhausted.',
  timeout: 'The decision model did not answer before the timeout.',
  invalid: 'The decision model failed or returned an answer the guard could not read.',
};

export function GuardFileCheckDialog({ data }: DialogComponentProps<null, GuardFileCheckSeed>) {
  const seed = data;
  const check = useQuery({
    queryKey: [
      'content-guard-file-check',
      seed?.orgId ?? '',
      seed?.projectId ?? '',
      seed?.filePath ?? '',
      seed?.worktreeId ?? '',
    ],
    queryFn: async (): Promise<GuardInspection> => {
      if (!seed) {
        throw new Error('No file selected');
      }
      const text = await readProjectFileText(seed.projectId, seed.filePath, seed.worktreeId);
      return await scanContentGuard(seed.orgId, {
        text: text.slice(0, 40000),
        target: seed.filePath,
      });
    },
    enabled: seed !== null && seed !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  return (
    <div className="flex flex-col gap-4" data-testid="content-guard-file-check">
      <p className="font-mono text-muted-foreground text-xs">{seed?.filePath ?? ''}</p>
      {check.isPending ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Spinner className="size-4" /> Reading the file and asking the decision model…
        </div>
      ) : null}
      {check.isError ? <SettingsErrorBanner message={check.error.message} /> : null}
      {check.data === undefined ? null : <CheckResult inspection={check.data} />}
      <p className="text-muted-foreground text-xs">
        This is a preview: it does not change the file and does not write a finding.
      </p>
    </div>
  );
}

function CheckResult({ inspection }: { inspection: GuardInspection }) {
  const verdict = inspection.verdict;
  const skipped = verdict?.skipped;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {skipped === undefined ? (
          <Badge variant={inspection.flagged ? 'destructive' : 'secondary'}>
            {inspection.flagged ? (
              <ShieldAlertIcon className="size-3.5" />
            ) : (
              <ShieldCheckIcon className="size-3.5" />
            )}
            {inspection.flagged ? 'Would be flagged' : 'Would pass'}
          </Badge>
        ) : (
          <Badge variant="outline">Not decided</Badge>
        )}
        {verdict === undefined ? null : (
          <>
            <span>
              Label: <span className="font-medium">{labelOf(verdict.label)}</span>
            </span>
            <span className="text-muted-foreground">
              score {(verdict.score * 100).toFixed(0)}% · threshold{' '}
              {(inspection.threshold * 100).toFixed(0)}%
            </span>
          </>
        )}
      </div>
      {skipped === undefined ? null : (
        <p className="text-status-warn text-xs">{SKIP_TEXT[skipped]}</p>
      )}
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
              <th className="w-40 px-3 py-2 font-medium">Signal</th>
              <th className="w-16 px-3 py-2 font-medium">Line</th>
              <th className="px-3 py-2 font-medium">Match</th>
            </tr>
          </thead>
          <tbody>
            {inspection.hits.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-center text-muted-foreground text-xs">
                  No prefilter rule matched this file.
                </td>
              </tr>
            ) : (
              inspection.hits.map((hit) => (
                <tr key={`${hit.id}:${hit.line}`} className="border-b last:border-b-0">
                  <td className="px-3 py-2 align-top">
                    <Badge variant="secondary" className="font-mono font-normal">
                      {hit.id}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 align-top text-muted-foreground text-xs">{hit.line}</td>
                  <td className="px-3 py-2 align-top">
                    <code className="break-all font-mono text-[11px]">{hit.match}</code>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function labelOf(label: GuardVerdictLabel): string {
  return LABEL_TEXT[label];
}
