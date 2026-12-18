import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { evalBenchQuery } from '@/shared/api/eval-bench';
import { Spinner } from '@/shared/ui/spinner';
import { BenchLoadError } from './eval-bench-load-error';
import { EvalBenchView } from './eval-bench-view';

export function EvalBenchSurface({ orgId, benchId }: { orgId: string; benchId: string }) {
  const benchQuery = useQuery(evalBenchQuery(orgId, benchId));
  const snapshot = benchQuery.data;
  let content: ReactNode;
  if (snapshot) {
    content = (
      <EvalBenchView
        key={benchId}
        orgId={orgId}
        benchId={benchId}
        snapshot={snapshot}
        isFetching={benchQuery.isFetching}
        refreshError={benchQuery.isError ? benchQuery.error : null}
        onRefresh={() => void benchQuery.refetch()}
      />
    );
  } else if (benchQuery.isError) {
    content = (
      <BenchLoadError
        orgId={orgId}
        error={benchQuery.error}
        onRetry={() => void benchQuery.refetch()}
      />
    );
  } else {
    content = (
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        <Spinner className="size-5" />
      </div>
    );
  }
  return content;
}
