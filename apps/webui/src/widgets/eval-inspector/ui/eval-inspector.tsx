import type { EvalParticipantTarget, EvalParticipantView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftIcon, FlaskConicalIcon, PencilIcon, XIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useDeskStore } from '@/features/desk';
import { EvalTrialDetail } from '@/features/eval-bench/lab/ui/eval-trial-drawer';
import { useEvalInspectorStore } from '@/features/eval-bench/model/eval-inspector.store';
import { useEvalBenchActions } from '@/features/eval-bench/model/use-eval-bench';
import { EvalColumnSettingsContent } from '@/features/eval-bench/ui/eval-column-settings-content';
import { EvalPromptDialog } from '@/features/eval-bench/ui/eval-prompt-dialog';
import { orgScopedAgentsQuery } from '@/shared/api';
import { evalBenchQuery } from '@/shared/api/eval-bench';
import { evalVariantsQuery } from '@/shared/api/eval-lab';
import { evalBenchReportQuery } from '@/shared/api/eval-lab-report';
import { Button } from '@/shared/ui/button';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';

function participantKey(participant: EvalParticipantView): string {
  const target = participant.target;
  if (target.kind === 'agent') {
    return `${participant.id}-agent-${target.agentId}`;
  }
  if (target.kind === 'variant') {
    return `${participant.id}-variant-${target.variantId}`;
  }
  return `${participant.id}-external-${target.runnerId}:${target.model ?? ''}:${target.effort ?? ''}:${target.variant ?? ''}`;
}

function notifyError(title: string, error: unknown): void {
  toast.add({
    title,
    description: error instanceof Error ? error.message : 'Request failed',
  });
}

export function EvalInspector({
  width,
  orgId,
  benchId,
}: {
  width?: number;
  orgId: string;
  benchId: string;
}) {
  const inspector = useEvalInspectorStore();
  const snapshotQuery = useQuery({
    ...evalBenchQuery(orgId, benchId),
    enabled: Boolean(orgId && benchId),
  });
  const agentsQuery = useQuery({ ...orgScopedAgentsQuery(orgId), enabled: Boolean(orgId) });
  const variantsQuery = useQuery({ ...evalVariantsQuery(orgId), enabled: Boolean(orgId) });
  const actions = useEvalBenchActions(orgId, benchId);
  const [promptOpen, setPromptOpen] = useState(false);
  const close = () => {
    useEvalInspectorStore.getState().close();
    useDeskStore.getState().setInspectorOpen(false);
  };
  const snapshot = snapshotQuery.data;
  const mode = inspector.benchId === benchId ? inspector.mode : null;
  const participantId = inspector.benchId === benchId ? inspector.participantId : null;
  const trialId = inspector.benchId === benchId ? inspector.trialId : null;
  const reportQuery = useQuery({
    ...evalBenchReportQuery(orgId, benchId),
    enabled: Boolean(orgId && benchId) && mode === 'trial' && trialId !== null,
  });
  const participants = snapshot
    ? [...snapshot.participants].sort((left, right) => left.position - right.position)
    : [];
  const participant = participantId
    ? participants.find((item) => item.id === participantId)
    : undefined;
  const agents = agentsQuery.data?.items ?? [];
  const variants = variantsQuery.data?.items ?? [];
  const target = participant?.target;
  const agent =
    target?.kind === 'agent' ? (agents.find((item) => item.id === target.agentId) ?? null) : null;
  const variant =
    target?.kind === 'variant'
      ? (variants.find((item) => item.id === target.variantId) ?? null)
      : null;
  const baseAgent = variant?.sourceAgentId
    ? (agents.find((item) => item.id === variant.sourceAgentId) ?? null)
    : null;

  const handleUpdate = async (targetParticipantId: string, target: EvalParticipantTarget) => {
    try {
      await actions.updateParticipant.mutateAsync({
        participantId: targetParticipantId,
        target,
      });
      toast.add({ title: 'Participant updated' });
    } catch (error) {
      notifyError('Could not update participant', error);
      throw error;
    }
  };

  const handleUpdateBench = async (input: { title?: string; prompt?: string }) => {
    try {
      await actions.updateBench.mutateAsync(input);
    } catch (error) {
      notifyError('Could not update eval', error);
      throw error;
    }
  };
  const handleCancelParticipant = (targetParticipantId: string) => {
    actions.cancelParticipant.mutate(targetParticipantId, {
      onError: (error) => notifyError('Could not cancel participant', error),
    });
  };
  const promptLocked =
    snapshot?.bench.suite !== null ||
    snapshot?.bench.status !== 'draft' ||
    snapshot?.bench.startedAt !== null;
  let promptLockReason = '';
  if (snapshot?.bench.suite !== null) {
    promptLockReason = 'Prompts come from suite cases for this eval.';
  } else if (promptLocked) {
    promptLockReason = 'The prompt is locked after runs start.';
  }

  let title = 'Eval inspector';
  let subtitle = snapshot?.bench.title ?? 'Loading eval…';
  if (mode === 'settings') {
    title = 'Participant settings';
    subtitle = participant?.label ?? 'Participant';
  } else if (mode === 'trial') {
    title = 'Trial details';
  }

  let body: ReactNode;
  if (snapshotQuery.isPending) {
    body = (
      <div className="flex flex-1 items-center justify-center py-10">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  } else if (!snapshot) {
    body = (
      <p className="px-1.5 py-3 text-muted-foreground text-xs">
        {snapshotQuery.isError ? snapshotQuery.error.message : 'Eval unavailable.'}
      </p>
    );
  } else if (mode === 'settings') {
    body = participant ? (
      <EvalColumnSettingsContent
        key={participantKey(participant)}
        orgId={orgId}
        participant={participant}
        agent={agent}
        variant={variant}
        baseAgent={baseAgent}
        onClose={close}
        onUpdate={handleUpdate}
      />
    ) : (
      <p className="px-1.5 py-3 text-muted-foreground text-xs">Participant unavailable.</p>
    );
  } else if (mode === 'trial') {
    const report = reportQuery.data;
    if (trialId === null) {
      body = <p className="px-1.5 py-3 text-muted-foreground text-xs">Trial unavailable.</p>;
    } else if (reportQuery.isPending) {
      body = (
        <div className="flex flex-1 items-center justify-center py-10">
          <Spinner className="size-4 text-muted-foreground" />
        </div>
      );
    } else if (report === undefined) {
      body = (
        <p className="px-1.5 py-3 text-muted-foreground text-xs">
          {reportQuery.isError ? reportQuery.error.message : 'Results unavailable.'}
        </p>
      );
    } else {
      body = (
        <EvalTrialDetail
          embedded
          orgId={orgId}
          benchId={benchId}
          report={report}
          trialId={trialId}
          pendingCancelId={
            actions.cancelParticipant.isPending
              ? (actions.cancelParticipant.variables ?? null)
              : null
          }
          onCancelParticipant={handleCancelParticipant}
          onClose={() => useEvalInspectorStore.getState().showOverview(benchId)}
        />
      );
    }
  } else {
    body = (
      <div className="flex flex-col gap-2">
        <p className="px-1.5 text-muted-foreground text-xs leading-snug">
          Open participant settings from the eval board to inspect and edit here. Verdict and
          results live in the Results view.
        </p>
        <div className="mt-1 flex flex-col gap-1">
          {participants.map((item) => (
            <button
              key={item.id}
              type="button"
              className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-xs hover:bg-muted"
              onClick={() => useEvalInspectorStore.getState().openSettings(benchId, item.id)}
            >
              <FlaskConicalIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
              <span className="text-[10px] text-muted-foreground">Settings</span>
            </button>
          ))}
        </div>
        <section
          className="mt-2 flex flex-col gap-2 rounded-lg border bg-card/40 p-2.5"
          data-testid="eval-inspector-test-settings"
        >
          <h2 className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Eval settings
          </h2>
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium text-muted-foreground text-xs">Prompt</span>
            <span title={promptLocked ? promptLockReason : 'Edit prompt and title'}>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={promptLocked}
                title={promptLocked ? promptLockReason : 'Edit prompt and title'}
                aria-label="Edit prompt and title"
                data-testid="eval-inspector-prompt-edit"
                onClick={() => setPromptOpen(true)}
              >
                <PencilIcon className="size-3.5" />
              </Button>
            </span>
          </div>
          <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-muted/20 px-2 py-1.5 text-xs leading-relaxed">
            {snapshot.bench.prompt}
          </p>
          {snapshot.bench.suite !== null ? (
            <p className="text-[11px] text-muted-foreground">
              Suite: {snapshot.bench.suite.definition.name} —{' '}
              {snapshot.bench.suite.definition.cases.length} case
              {snapshot.bench.suite.definition.cases.length === 1 ? '' : 's'} ·{' '}
              {snapshot.bench.repeatCount} repeat{snapshot.bench.repeatCount === 1 ? '' : 's'}.
              Prompts come from suite cases.
            </p>
          ) : null}
          {promptLocked && snapshot.bench.suite === null ? (
            <p className="text-[11px] text-muted-foreground">{promptLockReason}</p>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <>
      <aside
        className="flex h-svh w-full shrink-0 flex-col self-stretch bg-background"
        style={width === undefined ? undefined : { width }}
        data-testid="eval-inspector"
      >
        <header className="flex shrink-0 items-start gap-1.5 px-2.5 pt-3 pb-2">
          {mode !== null ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              title="Back to Eval inspector overview"
              aria-label="Back to Eval inspector overview"
              data-testid="eval-inspector-back"
              onClick={() => useEvalInspectorStore.getState().showOverview(benchId)}
            >
              <ArrowLeftIcon className="size-3.5" />
            </Button>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="truncate font-medium text-[13px] leading-tight">{title}</p>
            <p className="truncate text-[11px] text-muted-foreground leading-tight">{subtitle}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Close inspector"
            aria-label="Close inspector"
            onClick={close}
          >
            <XIcon className="size-3.5" />
          </Button>
        </header>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col px-3 pt-3 pb-10">{body}</div>
        </ScrollArea>
      </aside>
      {promptOpen && snapshot ? (
        <EvalPromptDialog
          bench={snapshot.bench}
          onClose={() => setPromptOpen(false)}
          onSave={handleUpdateBench}
        />
      ) : null}
    </>
  );
}
