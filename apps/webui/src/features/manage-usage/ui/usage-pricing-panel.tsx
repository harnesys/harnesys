import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { repriceUsage, type UsageReport, type UsageRepriceResult } from '@/entities/usage';
import { studioPath } from '@/shared/config/routes';
import { formatUsd } from '@/shared/lib/format-price';
import { Button } from '@/shared/ui/button';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';

export function UsagePricingPanel({
  orgId,
  report,
  range,
}: {
  orgId: string;
  report: UsageReport;
  range: { from: string; to: string };
}) {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState<UsageRepriceResult | null>(null);
  const previewMutation = useMutation({
    mutationFn: () => repriceUsage(orgId, { ...range, dryRun: true }),
    onSuccess: (result) => setPreview(result),
    onError: (error: unknown) =>
      toast.add({
        title: 'Could not preview recalculation',
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
  const applyMutation = useMutation({
    mutationFn: () => repriceUsage(orgId, { ...range, dryRun: false }),
    onSuccess: async (result) => {
      setPreview(null);
      toast.add({
        title: 'Usage costs recalculated',
        description: `${result.updated} calls updated · ${formatUsd(result.totalCostUsd)} total`,
      });
      await queryClient.invalidateQueries({ queryKey: ['usage', orgId] });
    },
    onError: (error: unknown) =>
      toast.add({
        title: 'Could not recalculate costs',
        description: error instanceof Error ? error.message : 'Unknown error',
      }),
  });
  const unpricedModels = report.byModel
    .filter((row) => row.unpriced > 0)
    .sort((left, right) => right.unpriced - left.unpriced)
    .slice(0, 8);
  const busy = previewMutation.isPending || applyMutation.isPending;
  return (
    <SettingsSection
      label="Pricing coverage"
      description="How model calls were priced in this range. Recalculation applies current catalog and manual prices to historical rows; provider-reported costs are kept."
    >
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span>
            Catalog <span className="font-mono">{report.pricing.catalogCalls}</span>
          </span>
          <span>
            Manual <span className="font-mono">{report.pricing.manualCalls}</span>
          </span>
          <span>
            Provider <span className="font-mono">{report.pricing.providerCalls}</span>
          </span>
          <span className={report.pricing.noneCalls > 0 ? 'text-status-warn' : ''}>
            No price <span className="font-mono">{report.pricing.noneCalls}</span>
          </span>
          <span className="text-muted-foreground">
            Free <span className="font-mono">{report.totals.zeroPricedCalls}</span>
          </span>
        </div>
        {unpricedModels.length > 0 ? (
          <div className="flex flex-col gap-1 text-xs">
            <span className="text-muted-foreground">Models with calls that have no price:</span>
            <div className="flex flex-wrap gap-1.5">
              {unpricedModels.map((row) => (
                <span key={row.key ?? 'unknown'} className="rounded-md border px-2 py-1 font-mono">
                  {row.key || 'unknown'} · {row.unpriced}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => previewMutation.mutate()}
          >
            Preview recalculation
          </Button>
          {preview !== null ? (
            <Button
              size="sm"
              disabled={busy || preview.updated === 0}
              onClick={() => applyMutation.mutate()}
            >
              Apply {preview.updated} rows · {formatUsd(preview.totalCostUsd)}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            nativeButton={false}
            render={<Link to={studioPath.settings(orgId, 'providers')} />}
          >
            Open provider pricing
          </Button>
        </div>
        {preview !== null ? (
          <p className="text-muted-foreground text-xs">
            Preview: {preview.scanned} calls scanned, {preview.updated} would be updated,{' '}
            {preview.skipped} skipped (provider-priced or without a model id). Projected total{' '}
            {formatUsd(preview.totalCostUsd)}.
          </p>
        ) : null}
      </div>
    </SettingsSection>
  );
}
