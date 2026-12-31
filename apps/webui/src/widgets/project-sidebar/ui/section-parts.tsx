import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Thread } from '@/entities/thread';
import { AllSection } from './all-section';
import { AutomationsSection, AutomationsSectionActions } from './automations-section';
import { DashboardsSection, DashboardsSectionActions } from './dashboards-section';
import { EvalsSection, EvalsSectionActions } from './evals-section';
import { FeedsSection, FeedsSectionActions } from './feeds-section';
import { GitSectionActions, GitTitle } from './git-menu';
import { GitSection } from './git-section';
import { InboxSection, InboxSectionActions, InboxSectionBadge } from './inbox-section';
import { IssuesSection, IssuesSectionActions } from './issues-section';
import { ProjectsActions, ProjectsTitle, ProjectsTrees } from './projects-section';
import { SECTION_META, type SidebarSectionId } from './sections-meta';
import { TerminalSectionActions } from './terminal-create-menu';
import { TerminalSection } from './terminal-section';
import { ThreadsSectionActions } from './threads-section-actions';
import { WorkflowsSection } from './workflows-section';
import { WorkflowsSectionActions } from './workflows-section-actions';

export interface SectionParts {
  icon: ReactNode;
  title: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  horizontalScroll?: boolean;
  fill?: boolean;
  actionsAlwaysVisible?: boolean;
  content: ReactNode;
}

export interface SectionPartsContext {
  agents: Agent[];
  inboxThreads: Thread[];
  errorThreads: Thread[];
  projectIds: string[];
  activeThreadId: string | null;
  activeBoardId: string | null;
  activeDashboardId: string | null;
  activeFeedId: string | null;
  activeTerminalSessionId: string | null;
  activeWorkflowId?: string | null;
  activeWorkflowRunId?: string | null;
  deskPending: boolean;
  onSelectDone: () => void;
}

export function sectionParts(id: SidebarSectionId, ctx: SectionPartsContext): SectionParts {
  const Icon = SECTION_META[id].icon;
  const { onSelectDone } = ctx;
  switch (id) {
    case 'inbox':
      return {
        icon: <Icon />,
        title: 'Inbox',
        badge: <InboxSectionBadge waiting={ctx.inboxThreads} errors={ctx.errorThreads} />,
        actions: (
          <InboxSectionActions waitingThreads={ctx.inboxThreads} errorThreads={ctx.errorThreads} />
        ),
        content: (
          <InboxSection
            waitingThreads={ctx.inboxThreads}
            errorThreads={ctx.errorThreads}
            activeThreadId={ctx.activeThreadId}
            onSelectDone={onSelectDone}
          />
        ),
      };
    case 'threads':
      return {
        icon: <Icon />,
        title: 'Threads',
        actions: <ThreadsSectionActions />,
        content: (
          <AllSection
            activeThreadId={ctx.activeThreadId}
            onSelectDone={onSelectDone}
            loading={ctx.deskPending}
          />
        ),
      };
    case 'feeds':
      return {
        icon: <Icon />,
        title: 'Feeds',
        actions: <FeedsSectionActions />,
        content: <FeedsSection activeFeedId={ctx.activeFeedId} onSelectDone={onSelectDone} />,
      };
    case 'projects':
      return {
        icon: <Icon />,
        title: <ProjectsTitle />,
        actions: <ProjectsActions />,
        horizontalScroll: true,
        content: <ProjectsTrees projectIds={ctx.projectIds} />,
      };
    case 'dashboards':
      return {
        icon: <Icon />,
        title: 'Dashboards',
        actions: <DashboardsSectionActions />,
        content: (
          <DashboardsSection
            activeDashboardId={ctx.activeDashboardId}
            onSelectDone={onSelectDone}
          />
        ),
      };
    case 'evals':
      return {
        icon: <Icon />,
        title: 'Experiments',
        actions: <EvalsSectionActions />,
        content: <EvalsSection activeThreadId={ctx.activeThreadId} onSelectDone={onSelectDone} />,
      };
    case 'issues':
      return {
        icon: <Icon />,
        title: 'Issues',
        actions: <IssuesSectionActions />,
        content: (
          <IssuesSection
            activeBoardId={ctx.activeBoardId}
            activeThreadId={ctx.activeThreadId}
            onSelectDone={onSelectDone}
            loading={ctx.deskPending}
          />
        ),
      };
    case 'workflows':
      return {
        icon: <Icon />,
        title: 'Workflows',
        actions: <WorkflowsSectionActions />,
        content: (
          <WorkflowsSection
            activeWorkflowId={ctx.activeWorkflowId ?? null}
            activeWorkflowRunId={ctx.activeWorkflowRunId ?? null}
            activeThreadId={ctx.activeThreadId}
            onSelectDone={onSelectDone}
          />
        ),
      };
    case 'automations':
      return {
        icon: <Icon />,
        title: 'Automations',
        actions: <AutomationsSectionActions agents={ctx.agents} onDone={onSelectDone} />,
        content: <AutomationsSection agents={ctx.agents} onSelectDone={onSelectDone} />,
      };
    case 'git':
      return {
        icon: <Icon />,
        title: <GitTitle />,
        actions: <GitSectionActions />,
        fill: true,
        content: <GitSection />,
      };
    case 'terminal':
      return {
        icon: <Icon />,
        title: 'Terminal',
        actions: <TerminalSectionActions onCreated={onSelectDone} />,
        content: (
          <TerminalSection
            activeSessionId={ctx.activeTerminalSessionId}
            onSelectDone={onSelectDone}
          />
        ),
      };
  }
}
