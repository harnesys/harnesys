import { useQuery } from '@tanstack/react-query';
import { SquareTerminalIcon } from 'lucide-react';
import { useProjects } from '@/entities/project';
import { useOpenNewTerminal } from '@/features/ide';
import { useOpenHostTerminal } from '@/features/ide/model/open-ide';
import { connectionStatusLabel, connectionStatusTone } from '@/features/manage-hosts/host-status';
import { hostsQuery } from '@/shared/api/hosts';
import { isHostTerminalError } from '@/shared/api/terminals';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { RowChip } from '@/shared/ui/capability-rows';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { StatusDot } from '@/shared/ui/status-dot';
import { toast } from '@/shared/ui/toast';
import { SidebarMenu, SidebarMenuBody, type SidebarMenuSection } from './sidebar-menu';

function showCreateError(error: unknown, openHosts: () => void): void {
  const description = error instanceof Error ? error.message : undefined;
  if (isHostTerminalError(error)) {
    toast.add({
      type: 'error',
      title: 'Failed to create terminal',
      description,
      actionProps: { children: 'Open Hosts', onClick: openHosts },
      data: { onClick: openHosts },
    });
    return;
  }
  toast.add({ type: 'error', title: 'Failed to create terminal', description });
}

function useTerminalCreateSections({ onCreated }: { onCreated?: () => void }) {
  const orgId = useOrgId() ?? '';
  const openNewTerminal = useOpenNewTerminal();
  const openHostTerminal = useOpenHostTerminal();
  const { openHosts } = useStudioNavigation();
  const projects = useProjects().data ?? [];
  const hosts = (useQuery(hostsQuery(orgId)).data ?? []).flatMap((host) =>
    host.kind === 'ssh' && host.connection !== undefined
      ? [{ id: host.id, name: host.name, connection: host.connection }]
      : [],
  );
  const run = (open: () => Promise<unknown>) => {
    void open().catch((error: unknown) => showCreateError(error, openHosts));
    onCreated?.();
  };
  const sections: SidebarMenuSection[] = [];
  if (projects.length === 0 && hosts.length === 0) {
    sections.push({
      id: 'empty',
      items: [
        {
          kind: 'action',
          id: 'empty',
          label: 'Open a shell in one of your sources or hosts.',
          disabled: true,
        },
      ],
    });
  }
  if (projects.length > 0) {
    sections.push({
      id: 'sources',
      label: 'Sources',
      items: projects.map((project) => ({
        kind: 'action' as const,
        id: project.id,
        label: project.name,
        icon: SquareTerminalIcon,
        testId: `terminals-create-${project.id}`,
        trailing:
          project.driver === 'ssh' ? (
            <span className="ml-auto flex">
              <RowChip>SSH</RowChip>
            </span>
          ) : undefined,
        onClick: () => run(() => openNewTerminal(project.id)),
      })),
    });
  }
  if (hosts.length > 0) {
    sections.push({
      id: 'hosts',
      label: 'Hosts',
      items: hosts.map((host) => ({
        kind: 'action' as const,
        id: host.id,
        label: host.name,
        testId: `terminals-create-host-${host.connection.id}`,
        leading: (
          <StatusDot
            tone={connectionStatusTone(host.connection.status.state)}
            label={connectionStatusLabel(host.connection.status.state)}
          />
        ),
        onClick: () => run(() => openHostTerminal(orgId, host.connection.id)),
      })),
    });
  }
  return sections;
}

export function TerminalCreateMenu({
  trigger,
  onCreated,
}: {
  trigger: React.ReactElement;
  onCreated?: () => void;
}) {
  const sections = useTerminalCreateSections({ onCreated });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="start" className="w-56">
        <SidebarMenuBody sections={sections} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TerminalSectionActions({ onCreated }: { onCreated?: () => void }) {
  const sections = useTerminalCreateSections({ onCreated });
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Terminal actions', testId: 'terminal-section-menu' },
        search: 'terminal',
        sections,
      }}
    />
  );
}
