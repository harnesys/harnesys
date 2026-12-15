import { CircleDotIcon, GlobeIcon, MessagesSquareIcon, ZapIcon } from 'lucide-react';
import { useIssueBoardStore } from '@/entities/issue';
import { useActiveOrgStore } from '@/entities/org-machine';
import { setActiveThreadId, useThreadStore } from '@/entities/thread';
import { openCreateChatDialog } from '@/features/create-chat';
import { useDeskStore, useProjectAgents } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import { useCreateAutomation } from '@/features/manage-automations';
import { startCreateIssue } from '@/features/manage-issues/model/issues';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import {
  CategoryLanding,
  CategoryLandingActionCard,
  CategoryLandingActions,
  CategoryLandingDescription,
  CategoryLandingEyebrow,
  CategoryLandingTitle,
} from '@/shared/ui/category-landing';
import { toast } from '@/shared/ui/toast';
import { pickBoard } from './board-pick-dialog';
export function IdeHome() {
  const urlOrgId = useOrgId();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgId = urlOrgId ?? storeOrgId ?? '';
  const { openBoard, openDesk, openThread } = useStudioNavigation();
  const agents = useProjectAgents(orgId || null);
  const createAutomation = useCreateAutomation(agents);
  return (
    <CategoryLanding data-testid="ide-home">
      <CategoryLandingEyebrow>HOME</CategoryLandingEyebrow>
      <CategoryLandingTitle>Nothing open</CategoryLandingTitle>
      <CategoryLandingDescription>
        Open items from the sidebar appear here as tabs.
      </CategoryLandingDescription>
      <div className="mt-8">
        <p className="mb-2.5 font-mono text-[10px] text-muted-foreground uppercase tracking-[0.14em]">
          Create
        </p>
        <CategoryLandingActions>
          <CategoryLandingActionCard
            icon={<MessagesSquareIcon />}
            title="New thread"
            description="Start a chat with a person or agent."
            onClick={() => {
              void openCreateChatDialog().then((threadId) => {
                const thread = threadId ? useThreadStore.getState().byId(threadId) : null;
                if (!thread?.orgId) {
                  return;
                }
                useIdeStore.getState().openThread(thread.orgId, thread.agentId, thread.id);
                useDeskStore.getState().setFocusedThreadId(thread.id);
                setActiveThreadId(thread.agentId, thread.id);
                openThread(thread.orgId, thread.id);
              });
            }}
          />
          <CategoryLandingActionCard
            icon={<CircleDotIcon />}
            title="New issue"
            description="Create an issue on a board."
            onClick={() => {
              void pickBoard(useIssueBoardStore.getState().boards).then((boardId) => {
                if (!boardId) {
                  return;
                }
                const board = useIssueBoardStore.getState().boardById(boardId);
                const entryStatus = board?.statuses.find((status) => status.isEntry);
                if (!entryStatus) {
                  toast.add({
                    title: 'No entry status',
                    description: 'Mark a status as entry in board settings before creating issues.',
                    type: 'error',
                  });
                  return;
                }
                void startCreateIssue(orgId, { boardId, statusKey: entryStatus.key });
                openBoard(boardId);
              });
            }}
          />
          <CategoryLandingActionCard
            icon={<GlobeIcon />}
            title="Open browser"
            description="Open a browser tab to preview a site."
            onClick={() => {
              if (!orgId) {
                return;
              }
              useIdeStore.getState().openPreview(orgId);
              openDesk();
            }}
          />
          <CategoryLandingActionCard
            icon={<ZapIcon />}
            title="New automation"
            description="Schedule recurring work for an agent."
            onClick={createAutomation}
          />
        </CategoryLandingActions>
      </div>
    </CategoryLanding>
  );
}
