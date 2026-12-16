import type { ProviderPublic } from '@harnesys/studio-shared';
import { ArrowUpIcon, SquareIcon, TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CompactionMarks } from '@/entities/agent';
import { useSessionStore } from '@/entities/session';
import type { PendingHitl } from '@/features/send-message';
import { cancelRun } from '@/shared/api';
import { findModelLabel } from '@/shared/lib/model-label';
import { Button } from '@/shared/ui/button';
import type { ComposerUsage } from '../model/composer-context';
import { ContextRing } from './context-ring';
import { UnverifiedModelCard } from './unverified-model-card';

export interface ComposerTrailingControlsProps {
  usage: ComposerUsage;
  compaction: CompactionMarks | null;
  contextWindow: number;
  agentReady: boolean;
  modelId: string | null;
  disabled: boolean;
  providers: ProviderPublic[];
  modelIncomplete: boolean;
  streaming: boolean;
  canSend: boolean;
  hitl: PendingHitl | null;
  threadId: string | null;
  activeRunId: string | null;
  onSubmit: () => void;
  children?: ReactNode;
  modelsButton?: ReactNode;
}

export function ComposerTrailingControls({
  usage,
  compaction,
  contextWindow,
  agentReady,
  modelId,
  disabled,
  providers,
  modelIncomplete,
  streaming,
  canSend,
  hitl,
  threadId,
  activeRunId,
  onSubmit,
  children,
  modelsButton,
}: ComposerTrailingControlsProps) {
  return (
    <div className="ml-auto flex shrink-0 items-center gap-0.5">
      <ContextRing
        last={usage.last}
        run={usage.run}
        thread={usage.thread}
        subagents={usage.subagents}
        stats={usage.stats}
        compaction={compaction}
        window={contextWindow}
        disabled={!agentReady}
      />
      {modelsButton}
      {modelIncomplete ? (
        <UnverifiedModelCard
          modelName={findModelLabel(modelId, providers)}
          title={modelId ? 'No context window' : 'No default model'}
          description={
            modelId
              ? 'This model has no context window set. Set it in project settings before running — the run will be rejected without it.'
              : 'Set a model on the graph default node before sending.'
          }
          limitations={['The agent cannot track context usage or compact safely']}
          footer={modelId ? 'Sending is disabled for this model' : 'Sending is disabled'}
        >
          <button
            type="button"
            className="inline-flex size-7 items-center justify-center text-destructive transition-colors hover:text-destructive/75 focus-visible:outline-none"
            data-testid="model-no-window"
          >
            <TriangleAlertIcon className="size-3.5" />
          </button>
        </UnverifiedModelCard>
      ) : null}
      {children}
      <ComposerSendStopButton
        streaming={streaming}
        disabled={disabled || modelIncomplete}
        canSend={canSend}
        hitl={hitl}
        threadId={threadId}
        activeRunId={activeRunId}
        onSubmit={onSubmit}
      />
    </div>
  );
}

function ComposerSendStopButton({
  streaming,
  disabled,
  canSend,
  hitl,
  threadId,
  activeRunId,
  onSubmit,
}: {
  streaming: boolean;
  disabled: boolean;
  canSend: boolean;
  hitl: PendingHitl | null;
  threadId: string | null;
  activeRunId: string | null;
  onSubmit: () => void;
}) {
  if (streaming) {
    return (
      <Button
        size="icon-xs"
        variant="destructive"
        className="rounded-full"
        onClick={() => {
          if (!threadId) {
            return;
          }
          useSessionStore.getState().abortRun(threadId);
          if (activeRunId) {
            void cancelRun(threadId, activeRunId).catch(() => {});
          }
        }}
        title="Stop generation"
      >
        <SquareIcon className="size-3 fill-current" />
        <span className="sr-only">Stop</span>
      </Button>
    );
  }
  return (
    <Button
      size="icon-xs"
      disabled={disabled || !canSend}
      onClick={onSubmit}
      title={hitl ? 'Answer the agent question' : undefined}
    >
      <ArrowUpIcon />
      <span className="sr-only">Send</span>
    </Button>
  );
}
