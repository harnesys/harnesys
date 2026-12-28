import { CircleDotIcon, GlobeIcon, MessagesSquareIcon, SparklesIcon, ZapIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useIssueBoardStore } from '@/entities/issue';
import { useActiveOrgStore } from '@/entities/org-machine';
import { setActiveThreadId, useThreadStore } from '@/entities/thread';
import { openCreateChatDialog } from '@/features/create-chat';
import { useDeskStore, useProjectAgents } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import { useCreateAutomation } from '@/features/manage-automations';
import { createBoardFromTemplate, openBoardPresetDialog } from '@/features/manage-issues';
import { startCreateIssue } from '@/features/manage-issues/model/issues';
import {
  nextWizardStep,
  type OnboardingWizardStepId,
} from '@/features/onboarding/model/onboarding-progress';
import { TOUR_TRIGGER_ICON } from '@/features/onboarding/model/tour-steps';
import { useProductTourStore } from '@/features/onboarding/model/tour-store';
import { useOnboardingWizard } from '@/features/onboarding/model/use-onboarding-progress';
import { wizardStepRoute } from '@/features/onboarding/model/wizard-route';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { Button } from '@/shared/ui/button';
import {
  CategoryLanding,
  CategoryLandingActionCard,
  CategoryLandingActions,
  CategoryLandingDescription,
  CategoryLandingEyebrow,
  CategoryLandingTitle,
} from '@/shared/ui/category-landing';
import { toast } from '@/shared/ui/toast';
import { useAssistantChatStore } from '@/widgets/assistant-chat/model/assistant-chat.store';
import { pickBoard } from './board-pick-dialog';

const SETUP_HINTS: Record<OnboardingWizardStepId, { title: string; body: string }> = {
  provider: {
    title: 'Connect a model provider',
    body: 'Agents need a model to think with. Add an API or local runtime to get started.',
  },
  models: {
    title: 'Attach a model',
    body: 'Pick at least one model so agents can answer and run tools.',
  },
  agents: {
    title: 'Add your first agent',
    body: 'Genie is the default chief of staff and can set things up for you.',
  },
};

export function IdeHome({ replaceTabId }: { replaceTabId?: string } = {}) {
  const urlOrgId = useOrgId();
  const storeOrgId = useActiveOrgStore((state) => state.orgId);
  const orgId = urlOrgId ?? storeOrgId ?? '';
  const navigate = useNavigate();
  const { openBoard, openDesk, openThread } = useStudioNavigation();
  const agents = useProjectAgents(orgId || null);
  const createAutomation = useCreateAutomation(agents);
  const wizard = useOnboardingWizard(orgId || null);
  const nextSetupStep = wizard.ready ? nextWizardStep(wizard.wizard) : null;
  const TourIcon = TOUR_TRIGGER_ICON;

  const createIssue = async () => {
    if (!orgId) {
      return;
    }
    let boardId = await pickBoard(useIssueBoardStore.getState().boards);
    if (!boardId) {
      const template = await openBoardPresetDialog(orgId);
      if (!template) {
        return;
      }
      boardId = await createBoardFromTemplate(orgId, template);
      if (!boardId) {
        return;
      }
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
    useIdeStore.getState().openBoard(orgId, boardId, replaceTabId);
    openBoard(boardId);
  };

  return (
    <CategoryLanding data-testid="ide-home">
      <CategoryLandingEyebrow>HOME</CategoryLandingEyebrow>
      <CategoryLandingTitle>Ready when you are</CategoryLandingTitle>
      <CategoryLandingDescription>
        Open items from the sidebar appear here as tabs — or start something new below.
      </CategoryLandingDescription>
      {nextSetupStep ? (
        <div
          className="mt-5 flex items-center gap-3 rounded-xl border border-live/25 bg-[color-mix(in_oklab,var(--live)_6%,var(--background))] px-3 py-2.5"
          data-testid="home-setup-banner"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-live/25 bg-[color-mix(in_oklab,var(--live)_12%,transparent)] text-live">
            <SparklesIcon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-sm leading-4">{SETUP_HINTS[nextSetupStep].title}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
              {SETUP_HINTS[nextSetupStep].body}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0"
            data-testid="home-setup-continue"
            onClick={() => {
              if (orgId) {
                void navigate(wizardStepRoute(orgId, nextSetupStep));
              }
            }}
          >
            Continue setup
          </Button>
        </div>
      ) : null}
      <div className="mt-8" data-tour="quick-create">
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
                useIdeStore
                  .getState()
                  .openThread(thread.orgId, thread.agentId, thread.id, replaceTabId);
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
              void createIssue();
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
              useIdeStore.getState().openPreview(orgId, undefined, replaceTabId);
              openDesk();
            }}
          />
          <CategoryLandingActionCard
            icon={<ZapIcon />}
            title="New automation"
            description="Schedule recurring work for an agent."
            onClick={createAutomation}
          />
          <CategoryLandingActionCard
            icon={<SparklesIcon />}
            title="Ask the assistant"
            description="Get help or let Harnesys set things up for you."
            onClick={() => {
              useAssistantChatStore.getState().show();
            }}
          />
          <CategoryLandingActionCard
            icon={<TourIcon />}
            title="Take the tour"
            description="Replay the guided look around the workspace."
            onClick={() => {
              if (orgId) {
                useProductTourStore.getState().start(orgId);
              }
            }}
          />
        </CategoryLandingActions>
      </div>
    </CategoryLanding>
  );
}
