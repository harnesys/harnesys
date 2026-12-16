import type { Agent } from '@/entities/agent';
import type { Thread } from '@/entities/thread';
import { AllFlatSortMenu } from './all-flat-sort-menu';
import { AllSection, AllSectionActions } from './all-section';
import { ThreadsSearchToggle } from './all-section-toolbar';
import { AllConfigureMenu } from './all-sections-menu';
import { AutomationsSection, AutomationsSectionActions } from './automations-section';
import { DashboardsSection, DashboardsSectionActions } from './dashboards-section';
import { GitSectionActions, GitTitle } from './git-menu';
import { GitSection } from './git-section';
import { InboxSection, InboxSectionActions, InboxSectionBadge } from './inbox-section';
import { IssuesSection, IssuesSectionActions } from './issues-section';
import { ProjectsActions, ProjectsTitle, ProjectsTrees } from './projects-section';
import type { SectionParts } from './section-rail';
import { SECTION_META, type SidebarSectionId } from './sections-meta';
import { TerminalSection, TerminalSectionActions } from './terminal-section';
import { ThreadsActionsMenu } from './threads-actions-menu';

export interface SectionPartsContext {
  agents: Agent[];
  inboxThreads: Thread[];
  errorThreads: Thread[];
  projectIds: string[];
  activeThreadId: string | null;
  activeBoardId: string | null;
  activeTerminalSessionId: string | null;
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
        actions: <InboxSectionActions />,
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
        actions: (
          <>
            <ThreadsSearchToggle />
            <AllSectionActions />
            <AllFlatSortMenu />
            <AllConfigureMenu />
            <ThreadsActionsMenu />
          </>
        ),
        content: (
          <AllSection
            activeThreadId={ctx.activeThreadId}
            onSelectDone={onSelectDone}
            loading={ctx.deskPending}
          />
        ),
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
        content: <DashboardsSection onSelectDone={onSelectDone} />,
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
