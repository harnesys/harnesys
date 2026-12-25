import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { DialogFooter } from '@/shared/ui/dialog';
import { FieldLabel } from '@/shared/ui/field';
import { RowListSkeleton } from '@/shared/ui/settings-kit';

export interface ImpactRow {
  key: string;
  icon: ReactNode;
  title: string;
  detail: string | null;
}

export interface ImpactConfirmData<TImpact> {
  orgId: string;
  testId: string;
  queryKey: readonly unknown[];
  query: () => Promise<TImpact>;
  rows: (impact: TImpact | undefined) => ImpactRow[];
  confirm: (acknowledge: boolean) => Promise<void>;
  confirmLabel: string;
  pendingLabel: string;
  noImpactText: string;
  footnote: ReactNode;
}

export function ImpactConfirmDialog<TImpact>({
  onResolve,
  data,
}: DialogComponentProps<boolean, ImpactConfirmData<TImpact>>) {
  const queryClient = useQueryClient();
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const impact = useQuery({
    queryKey: data?.queryKey ?? [],
    queryFn: data?.query,
    enabled: data !== undefined,
  });
  const confirm = useMutation({
    mutationFn: async (acknowledge: boolean) => {
      await data?.confirm(acknowledge);
    },
    onSuccess: () => onResolve?.(true),
    onError: async (err: Error) => {
      setError(err.message);
      setAcknowledged(false);
      await queryClient.invalidateQueries({ queryKey: data?.queryKey });
    },
  });
  if (!data) {
    return null;
  }
  const acknowledgeId = `${data.testId}-acknowledge`;
  if (impact.isLoading) {
    return (
      <>
        <RowListSkeleton rows={3} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
            Cancel
          </Button>
        </DialogFooter>
      </>
    );
  }
  if (impact.isError) {
    return (
      <>
        <p className="text-destructive text-sm" data-testid={`${data.testId}-impact-error`}>
          Could not check consequences: {impact.error.message}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate(false)}
          >
            <Trash2Icon />
            Remove anyway
          </Button>
        </DialogFooter>
      </>
    );
  }
  const rows = data.rows(impact.data);
  const hasConsequences = rows.length > 0;
  return (
    <>
      <div className="flex flex-col gap-3" data-testid={`${data.testId}-impact`}>
        {rows.map((row) => (
          <div
            key={row.key}
            className="flex min-w-0 items-start gap-2.5 rounded-md border border-border/50 px-2.5 py-2"
          >
            <span className="mt-0.5 text-muted-foreground" aria-hidden="true">
              {row.icon}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm leading-5">{row.title}</p>
              {row.detail ? (
                <p className="truncate text-muted-foreground text-xs leading-4">{row.detail}</p>
              ) : null}
            </div>
          </div>
        ))}
        {!hasConsequences ? (
          <p className="text-muted-foreground text-sm" data-testid={`${data.testId}-no-impact`}>
            {data.noImpactText}
          </p>
        ) : null}
        <p className="text-muted-foreground text-xs leading-4">{data.footnote}</p>
        {error ? (
          <p className="text-destructive text-sm" data-testid={`${data.testId}-error`}>
            {error}
          </p>
        ) : null}
        {hasConsequences ? (
          <div className="flex items-start gap-2" data-testid={acknowledgeId}>
            <Checkbox
              id={acknowledgeId}
              className="mt-0.5"
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
            />
            <FieldLabel htmlFor={acknowledgeId} className="text-sm leading-5">
              I understand these consequences and want to continue.
            </FieldLabel>
          </div>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={confirm.isPending || (hasConsequences && !acknowledged)}
          data-testid={`${data.testId}-confirm`}
          onClick={() => confirm.mutate(hasConsequences)}
        >
          <Trash2Icon />
          {confirm.isPending ? data.pendingLabel : data.confirmLabel}
        </Button>
      </DialogFooter>
    </>
  );
}
