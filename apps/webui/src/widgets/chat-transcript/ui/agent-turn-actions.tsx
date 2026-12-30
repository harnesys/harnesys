import { useDeskStore, useSelectedAgent, useSelectedThread } from '@/features/desk';
import { proposeSkillImprovement } from '@/features/manage-org-skills/model/improve-skill-flow';
import { openImproveSkillDialog } from '@/features/manage-org-skills/model/skill-editor-dialogs';
import { openPromptEditor } from '@/features/manage-prompts';
import { branchThread } from '@/features/switch-thread';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { stripThreadAttachmentLinks } from '@/shared/lib/thread-attachment-link';
import { toast } from '@/shared/ui/toast';
import { useMessageRating } from '../model/use-message-rating';
import { MessageActions } from './message-actions';

export function TurnMessageActions({
  runId,
  threadId,
  threadSeq,
  answerText,
  inherited,
  onReply,
}: {
  runId: string;
  threadId?: string;
  threadSeq?: number;
  answerText: string;
  inherited: boolean;
  onReply?: () => void;
}) {
  const rating = useMessageRating(threadId, threadSeq);
  const agent = useSelectedAgent();
  const thread = useSelectedThread();
  const projectId = studioFocusProjectId(useStudioLocation().focus);
  const { openThread } = useStudioNavigation();
  const copyText = stripThreadAttachmentLinks(answerText);
  return (
    <MessageActions
      entryId={runId}
      inherited={inherited}
      speakText={answerText}
      rating={rating.value}
      ratingBusy={rating.busy}
      onRate={threadId && threadSeq ? rating.setValue : undefined}
      onReply={onReply}
      onCopy={() => {
        void navigator.clipboard.writeText(copyText);
        toast.add({ title: 'Copied.' });
      }}
      onSaveAsPrompt={
        agent && copyText.trim().length > 0
          ? () => {
              void openPromptEditor({
                orgId: agent.orgId,
                initialAgentId: agent.id,
                initialDescription: copyText,
              });
            }
          : undefined
      }
      onTeach={
        agent && threadId
          ? () => {
              void openImproveSkillDialog(agent.orgId).then(async (skillName) => {
                if (!skillName) {
                  return;
                }
                try {
                  await proposeSkillImprovement(threadId, skillName);
                } catch (error) {
                  toast.add({
                    title: 'Could not start skill update',
                    description: error instanceof Error ? error.message : 'Request failed',
                  });
                }
              });
            }
          : undefined
      }
      onBranch={() => {
        if (!agent || !thread || !projectId) {
          return;
        }
        void branchThread(runId, agent.id, thread.id, projectId).then((nextId) => {
          if (nextId) {
            useDeskStore.getState().setFocusedThreadId(nextId);
            openThread(projectId, nextId);
          }
        });
      }}
    />
  );
}
