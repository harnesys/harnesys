import { InboxIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Thread } from '@/entities/thread';
import { Badge } from '@/shared/ui/badge';
import { AllFlatSortMenu } from './all-flat-sort-menu';
import { AllSection, AllSectionActions } from './all-section';
import { AllConfigureMenu } from './all-sections-menu';
import { AutomationsSection, AutomationsSectionActions } from './automations-section';
import { DashboardsSection, DashboardsSectionActions } from './dashboards-section';
import { GitSectionActions, GitTitle } from './git-menu';
import { GitSection } from './git-section';
import { InboxSection } from './inbox-section';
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
        icon: <InboxIcon />,
        title: 'Inbox',
        badge: inboxCountBadge(ctx.errorThreads.length, ctx.inboxThreads.length),
        content: (
          <InboxSection
            threads={[...ctx.errorThreads, ...ctx.inboxThreads]}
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
        horizontalScroll: true,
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

function inboxCountBadge(errors: number, waiting: number): ReactNode {
  const badges: ReactNode[] = [];
  if (errors > 0) {
    badges.push(
      <Badge
        key="errors"
        variant="destructive"
        className="h-4 px-1.5 font-normal text-[10px] tabular-nums leading-none"
      >
        {errors}
      </Badge>,
    );
  }
  if (waiting > 0) {
    badges.push(
      <Badge
        key="waiting"
        variant="secondary"
        className="h-4 bg-status-warn/15 px-1.5 font-normal text-[10px] text-status-warn tabular-nums leading-none"
      >
        {waiting}
      </Badge>,
    );
  }
  return badges.length > 0 ? <span className="flex items-center gap-1">{badges}</span> : null;
}
