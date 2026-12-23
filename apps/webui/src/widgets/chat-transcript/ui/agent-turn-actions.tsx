import { useDeskStore, useSelectedAgent, useSelectedThread } from '@/features/desk';
import { openPromptEditor } from '@/features/manage-prompts';
import { branchThread } from '@/features/switch-thread';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { stripThreadAttachmentLinks } from '@/shared/lib/thread-attachment-link';
import { toast } from '@/shared/ui/toast';
import { MessageActions } from './message-actions';

export function TurnMessageActions({
  runId,
  answerText,
  inherited,
  onReply,
}: {
  runId: string;
  answerText: string;
  inherited: boolean;
  onReply?: () => void;
}) {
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
