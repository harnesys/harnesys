import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  isAgentSemanticListQuery,
  type MemoryReindexProgress,
  type MemoryStatusResponse,
  memoryStatusQuery,
  memoryStatusQueryKey,
  reindexMemoryStream,
} from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Progress } from '@/shared/ui/progress';
import { toast } from '@/shared/ui/toast';
import { PolicySection } from './memory-policy-sections';

export function MemorySemanticIndexSection({
  orgId,
  agentId,
}: {
  orgId: string;
  agentId: string | null;
}) {
  const queryClient = useQueryClient();
  const status = useQuery(memoryStatusQuery(orgId, agentId ?? undefined));
  const [progress, setProgress] = useState<MemoryReindexProgress | null>(null);
  const reindex = useMutation({
    mutationFn: () => {
      if (!agentId) {
        throw new Error('No agent selected');
      }
      return reindexMemoryStream(orgId, agentId, setProgress);
    },
    onSuccess: async (result) => {
      setProgress(null);
      await queryClient.invalidateQueries({ queryKey: memoryStatusQueryKey(orgId) });
      await queryClient.invalidateQueries({
        predicate: (query) => isAgentSemanticListQuery(orgId)(query.queryKey),
      });
      toast.add(
        result.reindexed === 0 && result.failed > 0
          ? {
              type: 'error',
              title: 'Reindex failed',
              description: `All ${result.failed} facts failed to embed: ${result.model}`,
            }
          : {
              title: 'Memory index rebuilt',
              description:
                result.failed > 0
                  ? `${result.reindexed} facts reindexed, ${result.failed} failed`
                  : `${result.reindexed} facts reindexed with ${result.model}`,
            },
      );
    },
    onError: () => {
      setProgress(null);
    },
  });
  return (
    <PolicySection title="Semantic index">
      {status.isPending ? null : (
        <MemoryIndexRow
          status={status.data}
          pending={reindex.isPending}
          progress={progress}
          error={reindex.isError ? reindex.error : null}
          modelLabel={
            status.data?.embedding
              ? `${status.data.embedding.provider} / ${status.data.embedding.model}`
              : null
          }
          onReindex={() => reindex.mutate()}
        />
      )}
    </PolicySection>
  );
}

function MemoryIndexRow(props: {
  status?: MemoryStatusResponse;
  pending: boolean;
  progress: MemoryReindexProgress | null;
  error: Error | null;
  modelLabel: string | null;
  onReindex: () => void;
}) {
  const indexing = props.status?.indexing;
  if (!indexing || indexing.total === 0) {
    return null;
  }
  const outdated = indexing.stale + indexing.missing;
  const canReindex = props.status?.embeddingsAvailable === true && outdated > 0;
  const percent =
    props.progress && props.progress.total > 0
      ? Math.round(((props.progress.done + props.progress.failed) / props.progress.total) * 100)
      : 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-[11px] text-muted-foreground leading-snug">
            {indexing.current} of {indexing.total} facts of this agent indexed with the active model
            {indexing.stale > 0 ? ` · ${indexing.stale} from an older model` : ''}
            {indexing.missing > 0
              ? ` · ${indexing.missing} not indexed${
                  indexing.failed > 0 ? ` (${indexing.failed} with errors)` : ''
                }`
              : ''}
            {props.status?.embeddingsAvailable === false
              ? ' — retrieval falls back to recency'
              : ''}
          </p>
          {props.error ? (
            <p className="text-[11px] text-destructive leading-snug">
              Reindex failed: {props.error.message}
            </p>
          ) : null}
        </div>
        {canReindex ? (
          <Button
            variant="outline"
            size="sm"
            disabled={props.pending}
            onClick={props.onReindex}
            data-testid="memory-reindex"
            title={
              props.modelLabel
                ? `Sends ${outdated} facts to ${props.modelLabel}. Facts already indexed with the active model are not touched. On paid models every call costs money.`
                : undefined
            }
          >
            {props.pending ? 'Reindexing...' : `Reindex ${outdated}`}
          </Button>
        ) : null}
      </div>
      {props.pending && props.progress ? (
        <div className="flex flex-col gap-1">
          <p className="text-[11px] text-muted-foreground leading-snug">
            Reindexing {props.progress.done + props.progress.failed} of {props.progress.total}...
            {props.progress.failed > 0 ? ` · ${props.progress.failed} failed` : ''}
          </p>
          <Progress value={percent} aria-label="Memory reindex progress" />
        </div>
      ) : null}
    </div>
  );
}
