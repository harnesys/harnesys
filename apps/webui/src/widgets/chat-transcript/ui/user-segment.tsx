import type { MessageQuote } from '@harnesys/contracts';
import type { SessionEvent, ThreadEventView } from '@harnesys/studio-shared';
import { memo, useState } from 'react';
import { useSessionStore } from '@/entities/session';
import { useSelectedAgent } from '@/features/desk';
import { openPromptEditor } from '@/features/manage-prompts';
import { jumpHandlerOf, QuoteBlock, quoteOfEvent, replyHandlerOf } from '@/features/message-quote';
import { editUserMessage, rerunIssueTask } from '@/features/send-message';
import { useOrgId } from '@/shared/config/location';
import { stripThreadAttachmentLinks } from '@/shared/lib/thread-attachment-link';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/ui/toast';
import { splitDirectiveTags } from '../model/directive-tag';
import type { MessageSide } from '../model/use-user-message-side';
import { useUserMessageSide } from '../model/use-user-message-side';
import { wakeViewOf } from '../model/wake-view';
import { EventWakeCard } from './event-wake-card';
import { MessageActions } from './message-actions';
import { ModeTagBadges } from './mode-tag-badge';
import { AttachmentPreview, uniqueAttachments } from './user-attachments';
import { AuthorLabel } from './user-author-label';
import { UserMessageBubble } from './user-message-bubble';
import { buildSendInput, UserMessageEditor } from './user-message-edit';
import { UserSegmentActions } from './user-segment-actions';

const ATTACHMENT_JUSTIFY: Record<MessageSide, string> = {
  start: 'justify-start',
  end: 'justify-end',
};
const ROW_ALIGN: Record<MessageSide, string> = {
  start: 'items-start',
  end: 'items-end',
};

function isAnchorSeq(anchorSeq: number | undefined, seq: number | undefined): boolean {
  return anchorSeq !== undefined && anchorSeq === seq;
}

function toggleHandlerOf(
  onToggleAnchor: ((threadSeq: number) => void) | undefined,
  seq: number | undefined,
): (() => void) | undefined {
  return onToggleAnchor && seq !== undefined ? () => onToggleAnchor(seq) : undefined;
}

function UserSegmentImpl({
  event,
  segmentKey,
  threadId,
  runId,
  anchorSeq,
  onToggleAnchor,
  inherited = false,
  readOnly = false,
}: {
  event: SessionEvent & { type: 'user' };
  segmentKey: string;
  threadId?: string;
  runId?: string;
  anchorSeq?: number;
  onToggleAnchor?: (threadSeq: number) => void;
  inherited?: boolean;
  streaming?: boolean;
  readOnly?: boolean;
}) {
  const atts = event.attachments;
  const rawText = event.text ?? '';
  const view = wakeViewOf(rawText, event.origin);
  const side = useUserMessageSide(event, threadId);
  const seq = event.threadSeq;
  const anchored = isAnchorSeq(anchorSeq, seq);
  const toggleAnchor = toggleHandlerOf(onToggleAnchor, seq);
  const { text: visibleText, badges, hidden } = splitDirectiveTags(rawText);
  const clientEventId = event.clientEventId;
  const sidecarSkills =
    !badges.some((badge) => badge.kind === 'skill') && clientEventId
      ? useSessionStore.getState().sentSkillsFor(clientEventId)
      : undefined;
  const parsedSkills = badges.flatMap((badge) => (badge.kind === 'skill' ? [badge.name] : []));
  const skillNames = parsedSkills.length > 0 ? parsedSkills : sidecarSkills;
  const [editing, setEditing] = useState(false);
  if (hidden) {
    return null;
  }
  const sendInput = buildSendInput(atts, sidecarSkills, event.quote);
  const onReply = replyHandlerOf(threadId, quoteOfEvent(event));
  const editable = Boolean(
    !inherited &&
      !readOnly &&
      threadId &&
      view === null &&
      (event.threadSeq !== undefined || clientEventId),
  );
  function saveEdit(text: string): void {
    if (!threadId) {
      return;
    }
    const threadSeq = event.threadSeq;
    const input =
      threadSeq !== undefined
        ? { threadId, threadSeq, text, ...sendInput }
        : { threadId, text, clientEventId, ...sendInput };
    void editUserMessage(input).catch((error: unknown) => {
      toast.add({
        title: 'Could not edit',
        description: error instanceof Error ? error.message : 'Edit failed',
      });
    });
  }
  if (view !== null) {
    return (
      <WakeSegment
        event={event}
        view={view}
        segmentKey={segmentKey}
        threadId={threadId}
        runId={runId}
        inherited={inherited}
        readOnly={readOnly}
      />
    );
  }
  const content = (
    <>
      <ModeTagBadges badges={badges} sidecarSkills={sidecarSkills} />
      {editing ? (
        <UserMessageEditor
          initialText={visibleText}
          onCancel={() => setEditing(false)}
          onSave={(text) => {
            setEditing(false);
            saveEdit(text);
          }}
        />
      ) : (
        <>
          <AuthorLabel event={event} threadId={threadId} />
          <QuotedReply quote={event.quote} threadId={threadId} />
          {visibleText ? (
            <UserMessageBubble
              text={visibleText}
              threadId={threadId}
              side={side}
              anchored={anchored}
            />
          ) : null}
          {atts?.length ? (
            <div className={cn('flex flex-wrap gap-2', ATTACHMENT_JUSTIFY[side])}>
              {uniqueAttachments(atts).map((item) => (
                <AttachmentPreview key={item.id} threadId={threadId ?? ''} item={item} />
              ))}
            </div>
          ) : null}
          {!inherited && !readOnly && threadId ? (
            <UserSegmentActions
              entryId={
                event.clientEventId ??
                (runId && event.seq !== undefined ? `${runId}:${event.seq}` : segmentKey)
              }
              align={side}
              rawText={rawText}
              bulletText={visibleText}
              threadId={threadId}
              runId={runId}
              anchored={anchored}
              onToggleAnchor={toggleAnchor}
              onReply={onReply}
              threadSeq={event.threadSeq}
              sendInput={sendInput}
              clientEventId={event.clientEventId}
              skills={skillNames}
              onEdit={editable ? () => setEditing(true) : undefined}
            />
          ) : null}
        </>
      )}
    </>
  );
  return (
    <div data-thread-seq={seq} className={cn('group/message flex flex-col gap-2', ROW_ALIGN[side])}>
      {content}
    </div>
  );
}

function QuotedReply({ quote, threadId }: { quote?: MessageQuote; threadId?: string }) {
  if (!quote) {
    return null;
  }
  return (
    <div className="max-w-[80%]">
      <QuoteBlock quote={quote} onJump={jumpHandlerOf(threadId, quote)} />
    </div>
  );
}

function WakeSegment({
  event,
  view,
  segmentKey,
  threadId,
  runId,
  inherited,
  readOnly,
}: {
  event: SessionEvent & { type: 'user' };
  view: ThreadEventView;
  segmentKey: string;
  threadId?: string;
  runId?: string;
  inherited: boolean;
  readOnly: boolean;
}) {
  const wakeActions =
    view.kind === 'issue' && !inherited && !readOnly && threadId ? (
      <IssueSegmentActions
        entryId={
          event.clientEventId ??
          (runId && event.seq !== undefined ? `${runId}:${event.seq}` : segmentKey)
        }
        rawText={event.text ?? ''}
        threadId={threadId}
        issueId={view.code || null}
      />
    ) : null;
  return (
    <div data-thread-seq={event.threadSeq} className="group/message flex flex-col gap-2">
      <EventWakeCard view={view} threadId={threadId} actions={wakeActions} />
    </div>
  );
}

function IssueSegmentActions({
  entryId,
  rawText,
  threadId,
  issueId,
}: {
  entryId: string;
  rawText: string;
  threadId: string;
  issueId: string | null;
}) {
  const orgId = useOrgId();
  const agent = useSelectedAgent();
  return (
    <MessageActions
      entryId={entryId}
      align="end"
      onCopy={() => {
        void navigator.clipboard.writeText(stripThreadAttachmentLinks(rawText));
        toast.add({ title: 'Copied.' });
      }}
      onSaveAsPrompt={
        agent && rawText.trim().length > 0
          ? () => {
              void openPromptEditor({
                orgId: agent.orgId,
                initialAgentId: agent.id,
                initialDescription: rawText,
              });
            }
          : undefined
      }
      onRetry={
        issueId && orgId
          ? () => {
              void rerunIssueTask({ orgId, threadId, issueId }).catch((error) => {
                toast.add({
                  title: 'Could not re-run',
                  description: error instanceof Error ? error.message : 'Re-run failed',
                });
              });
            }
          : undefined
      }
    />
  );
}

export const UserSegment = memo(UserSegmentImpl);
