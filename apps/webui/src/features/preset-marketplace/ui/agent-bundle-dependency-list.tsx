import type { AgentBundleDependency } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangleIcon, CheckIcon, PackageOpenIcon, ServerIcon } from 'lucide-react';
import { useState } from 'react';
import { orgMcpConfigQueryKey, upsertOrgMcpServer } from '@/shared/api/org-mcp';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';
import {
  dependencyKindLabel,
  dependencyStatusLabel,
  mcpBodyOf,
  mcpEndpointSummary,
  skillSearchTerm,
} from '../model/agent-bundle-import';
import { BundleSkillInstaller } from './bundle-skill-installer';

interface AgentBundleDependencyListProps {
  orgId: string;
  dependencies: AgentBundleDependency[];
  warnings: string[];
  onChanged: () => Promise<void> | void;
}

export function AgentBundleDependencyList({
  orgId,
  dependencies,
  warnings,
  onChanged,
}: AgentBundleDependencyListProps) {
  const queryClient = useQueryClient();
  const [activeSkill, setActiveSkill] = useState<string | null>(null);
  const installMcp = useMutation({
    mutationFn: (dependency: AgentBundleDependency) => {
      const body = mcpBodyOf(dependency);
      if (body === null) {
        throw new Error('MCP server definition is not included');
      }
      return upsertOrgMcpServer(orgId, dependency.name, body);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orgMcpConfigQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: ['orgs', orgId, 'mcp', 'live'] }),
      ]);
      toast.add({ title: 'MCP server added', description: result.server.serverId });
      await onChanged();
    },
    onError: (error) => {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not add MCP server',
      });
    },
  });

  const attention = dependencies.filter((dependency) => dependency.status !== 'ready');
  const ready = dependencies.filter((dependency) => dependency.status === 'ready');

  return (
    <div className="flex flex-col gap-3">
      {warnings.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-2 text-warning text-xs">
          {warnings.map((warning) => (
            <p key={warning} className="flex items-start gap-1.5 leading-relaxed">
              <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
              {warning}
            </p>
          ))}
        </div>
      ) : null}
      {attention.length === 0 ? (
        <p className="flex items-center gap-1.5 text-muted-foreground text-sm">
          <CheckIcon className="size-4 text-live" />
          All dependencies are available here.
        </p>
      ) : (
        <section className="flex flex-col gap-2">
          <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Needs attention ({attention.length})
          </p>
          {attention.map((dependency) => (
            <DependencyRow
              key={`${dependency.kind}:${dependency.name}`}
              dependency={dependency}
              orgId={orgId}
              activeSkill={activeSkill}
              onOpenSkill={() => setActiveSkill(dependency.name)}
              onCloseSkill={() => setActiveSkill(null)}
              onSkillInstalled={() => {
                setActiveSkill(null);
                void onChanged();
              }}
              installingMcp={installMcp.isPending}
              onInstallMcp={() => installMcp.mutate(dependency)}
            />
          ))}
        </section>
      )}
      {ready.length > 0 ? (
        <section className="flex flex-col gap-1.5">
          <p className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Ready ({ready.length})
          </p>
          <div className="flex flex-wrap gap-1">
            {ready.map((dependency) => (
              <Badge
                key={`${dependency.kind}:${dependency.name}`}
                variant="outline"
                className="font-mono text-[10px]"
                title={dependency.requiredBy.join(', ')}
              >
                {dependency.name}
              </Badge>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function DependencyRow({
  dependency,
  orgId,
  activeSkill,
  onOpenSkill,
  onCloseSkill,
  onSkillInstalled,
  installingMcp,
  onInstallMcp,
}: {
  dependency: AgentBundleDependency;
  orgId: string;
  activeSkill: string | null;
  onOpenSkill: () => void;
  onCloseSkill: () => void;
  onSkillInstalled: () => void;
  installingMcp: boolean;
  onInstallMcp: () => void;
}) {
  const statusTone = badgeToneOf(dependency);
  const showSkillInstaller = dependency.kind === 'skill' && activeSkill === dependency.name;
  const mcpBody = dependency.kind === 'mcp' ? mcpBodyOf(dependency) : null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={statusTone} className="text-[10px]">
          {dependencyStatusLabel(dependency)}
        </Badge>
        <span className="rounded border px-1.5 py-0 text-[10px] text-muted-foreground">
          {dependencyKindLabel(dependency.kind)}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{dependency.name}</span>
        <DependencyAction
          dependency={dependency}
          mcpBodyPresent={mcpBody !== null}
          installingMcp={installingMcp}
          onOpenSkill={onOpenSkill}
          onInstallMcp={onInstallMcp}
        />
      </div>
      {dependency.detail ? (
        <p className="text-muted-foreground text-xs leading-relaxed">{dependency.detail}</p>
      ) : null}
      {dependency.kind === 'mcp' ? (
        <p className="truncate font-mono text-[10px] text-muted-foreground">
          {mcpEndpointSummary(dependency)}
        </p>
      ) : null}
      <p className="truncate text-[10px] text-muted-foreground">
        Used by: {dependency.requiredBy.join(', ')}
      </p>
      {showSkillInstaller ? (
        <BundleSkillInstaller
          orgId={orgId}
          skillName={skillSearchTerm(dependency.name)}
          onInstalled={onSkillInstalled}
          onCancel={onCloseSkill}
        />
      ) : null}
    </div>
  );
}

function badgeToneOf(dependency: AgentBundleDependency): 'destructive' | 'secondary' | 'outline' {
  if (dependency.status === 'conflict') {
    return 'destructive';
  }
  return dependency.status === 'bundled' ? 'secondary' : 'outline';
}

function DependencyAction({
  dependency,
  mcpBodyPresent,
  installingMcp,
  onOpenSkill,
  onInstallMcp,
}: {
  dependency: AgentBundleDependency;
  mcpBodyPresent: boolean;
  installingMcp: boolean;
  onOpenSkill: () => void;
  onInstallMcp: () => void;
}) {
  if (dependency.kind === 'skill' && dependency.status === 'missing') {
    return (
      <Button type="button" variant="outline" size="xs" onClick={onOpenSkill}>
        <PackageOpenIcon data-icon="inline-start" />
        Find &amp; install
      </Button>
    );
  }
  if (dependency.kind === 'mcp' && dependency.status === 'missing' && mcpBodyPresent) {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={installingMcp}
        onClick={onInstallMcp}
      >
        <ServerIcon data-icon="inline-start" />
        Add server
      </Button>
    );
  }
  return null;
}
