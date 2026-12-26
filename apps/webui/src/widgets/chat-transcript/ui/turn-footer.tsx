import type { FeedRun } from '@/entities/session';
import { TurnMessageActions } from './agent-turn-actions';
import { type BranchChild, BranchPointBadge } from './branch-point-badge';
import { collectRunAttachments, RunAttachments } from './run-attachments';

export interface TurnFooterProps {
  run: FeedRun;
  runId: string;
  threadId?: string;
  streaming: boolean;
  inherited: boolean;
  readOnly: boolean;
  branchChildren?: BranchChild[];
  answerText: string;
  onReply?: () => void;
  showMessageActions?: boolean;
}

function footerFlags({
  run,
  threadId,
  streaming,
  inherited,
  branchChildren,
  answerText,
  readOnly,
  showMessageActions = true,
}: TurnFooterProps): { hasAttachments: boolean; hasActions: boolean } {
  const live = streaming && run.terminal === null;
  const hasAttachments = !live && collectRunAttachments(run, threadId).length > 0;
  const hasAnswerActions = Boolean(showMessageActions && answerText && !readOnly && !inherited);
  const hasActions = Boolean((branchChildren && branchChildren.length > 0) || hasAnswerActions);
  return { hasAttachments, hasActions };
}

export function hasTurnFooter(props: TurnFooterProps): boolean {
  const { hasAttachments, hasActions } = footerFlags(props);
  return hasAttachments || hasActions;
}

export function TurnFooter(props: TurnFooterProps) {
  const {
    run,
    runId,
    threadId,
    streaming,
    inherited,
    readOnly,
    branchChildren,
    answerText,
    onReply,
    showMessageActions = true,
  } = props;
  const { hasAttachments, hasActions } = footerFlags(props);
  if (!hasAttachments && !hasActions) {
    return null;
  }
  return (
    <>
      {hasAttachments ? (
        <RunAttachments
          run={run}
          threadId={threadId}
          live={streaming && run.terminal === null}
          className="mt-3"
        />
      ) : null}
      {hasActions ? (
        <div className="mt-3 flex items-center gap-1">
          {branchChildren && branchChildren.length > 0 ? (
            <BranchPointBadge runId={runId} branches={branchChildren} />
          ) : null}
          {showMessageActions && answerText && !readOnly && !inherited ? (
            <TurnMessageActions
              runId={runId}
              threadId={threadId}
              threadSeq={run.lastThreadSeq ?? undefined}
              answerText={answerText}
              inherited={inherited}
              onReply={onReply}
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
