import type { PluginListItem } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { orgAgentCapabilitiesQuery } from '@/shared/api/org-capabilities';
import { orgPluginsQuery } from '@/shared/api/org-plugins';
import { RowList } from '@/shared/ui/capability-rows';
import { sourceSections } from '../model/draft-overrides';
import { AgentSourceCard } from './agent-source-card';

export function AgentPluginsGrants({
  orgId,
  agentId,
  enabledPlugins,
  onPluginsChange,
}: {
  orgId: string;
  agentId: string | null;
  enabledPlugins: Record<string, boolean>;
  onPluginsChange: (next: Record<string, boolean>) => void;
}) {
  const pluginsListQuery = useQuery(orgPluginsQuery(orgId));
  const explainQuery = useQuery(orgAgentCapabilitiesQuery(orgId, agentId));
  const view = explainQuery.data;
  const plugins = pluginsListQuery.data ?? [];
  function togglePlugin(name: string, enable: boolean) {
    const next: Record<string, boolean> = {};
    for (const item of pluginsListQuery.data ?? []) {
      next[item.plugin.name] = enabledPlugins[item.plugin.name] ?? false;
    }
    next[name] = enable;
    onPluginsChange(next);
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {!pluginsListQuery.isPending && plugins.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground text-sm">No org plugins installed.</p>
      ) : null}
      <RowList>
        {plugins.map((item) => (
          <AgentSourceCard
            key={item.plugin.name}
            kind="plugin"
            name={item.plugin.name}
            description={item.plugin.description ?? pluginInventory(item)}
            granted={enabledPlugins[item.plugin.name] ?? false}
            sections={agentId ? sourceSections(view, `plugin:${item.plugin.name}`) : []}
            sectionsEmptyHint={
              agentId
                ? 'No skills, servers or hooks from this plugin.'
                : 'Save the agent to list granted skills, servers and hooks.'
            }
            onToggleGrant={(next) => togglePlugin(item.plugin.name, next)}
          />
        ))}
      </RowList>
    </div>
  );
}

function pluginInventory(item: PluginListItem): string {
  const plugin = item.plugin;
  return `${plugin.skillCount} skills · ${plugin.hookCount} hooks · ${plugin.agentCount} agents · ${plugin.commandCount} commands`;
}
