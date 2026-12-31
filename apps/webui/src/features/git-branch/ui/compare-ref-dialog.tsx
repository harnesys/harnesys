import type { GitCompareResponse } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { Loader2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { compareGitRefs } from '@/shared/api/git-refs';
import { cn } from '@/shared/lib/utils';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';

export interface CompareRefDialogData {
  sourceId: string;
  ref: string;
  against?: string;
  scope?: { hostId: string; worktreeId: string };
}

export function CompareRefDialog({
  onResolve,
  data,
}: DialogComponentProps<unknown, CompareRefDialogData>) {
  const sourceId = data?.sourceId ?? '';
  const scope = data?.scope;
  const query = useQuery({
    queryKey: [
      'sources',
      sourceId,
      'git',
      'compare',
      scope?.worktreeId ?? 'default',
      data?.against ?? '[working-tree]',
      data?.ref ?? '',
    ],
    queryFn: () =>
      compareGitRefs(
        sourceId,
        {
          ref: data?.ref ?? '',
          ...(data?.against ? { against: data.against } : {}),
        },
        scope,
      ),
    enabled: Boolean(sourceId && data?.ref),
  });
  let body: ReactNode;
  if (query.isPending) {
    body = (
      <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground text-sm">
        <Loader2Icon className="size-4 animate-spin" />
        Comparing…
      </div>
    );
  } else if (query.isError) {
    body = (
      <p className="rounded-md bg-destructive/10 px-3 py-2 text-destructive text-sm">
        {query.error instanceof Error ? query.error.message : 'Compare failed'}
      </p>
    );
  } else {
    body = <PatchView response={query.data} />;
  }
  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="min-h-0 overflow-auto rounded-md border bg-muted/20">{body}</div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onResolve?.()}>
          Close
        </Button>
      </DialogFooter>
    </div>
  );
}

function PatchView({ response }: { response: GitCompareResponse }) {
  if (!response.patch.trim()) {
    return <p className="px-3 py-8 text-center text-muted-foreground text-sm">No changes</p>;
  }
  return (
    <div className="w-max min-w-full whitespace-pre px-3 py-2 font-mono text-[11px] leading-[1.5]">
      {response.truncated ? (
        <div className="mb-2 text-[10px] text-status-warn">Diff truncated</div>
      ) : null}
      {response.patch.split('\n').map((line, index) => (
        <div key={`${index}-${line.slice(0, 24)}`} className={cn(lineColor(line), 'px-1')}>
          {line || ' '}
        </div>
      ))}
    </div>
  );
}

function lineColor(line: string): string {
  if (line.startsWith('diff --git') || line.startsWith('index ')) {
    return 'text-muted-foreground';
  }
  if (line.startsWith('+++') || line.startsWith('---')) {
    return 'text-muted-foreground';
  }
  if (line.startsWith('@@')) {
    return 'text-status-info';
  }
  if (line.startsWith('+')) {
    return 'bg-status-ok/10 text-status-ok';
  }
  if (line.startsWith('-')) {
    return 'bg-destructive/10 text-destructive';
  }
  return 'text-foreground/80';
}
