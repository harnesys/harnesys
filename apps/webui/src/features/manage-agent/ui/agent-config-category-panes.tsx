import type { AgentSourceLevel } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import type { MutableRefObject } from 'react';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import type { Agent } from '@/entities/agent';
import { memoryStatusQuery } from '@/shared/api';
import { cn } from '@/shared/lib/utils';
import { Pane } from '@/shared/ui/capability-rows';
import type { AgentCapabilitiesDraft } from '../model/agent-config';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';
import type { StudioGraphDocument } from '../model/agent-graph-document';
import { AgentAutoModePane } from './agent-auto-mode-pane';
import { AgentCapabilitiesPane } from './agent-capabilities-pane';
import type { AgentConfigCategory } from './agent-config-nav';
import { AgentIdentityPane, AgentLimitsPane } from './agent-config-panes';
import { AgentContextFields } from './agent-context-fields';
import { AgentExecutionPane } from './agent-execution-pane';
import { AgentGraphPane } from './agent-graph-pane';
import { AgentGuardRulesPane } from './agent-guard-rules-pane';
import { AgentHooksPane } from './agent-hooks-pane';
import { AgentIntegrationsPane } from './agent-integrations-pane';
import { AgentModesPane } from './agent-modes-pane';
import { AgentRulesPane } from './agent-rules-pane';
import { AgentSourcesPane } from './agent-sources-pane';
import { AgentSubagentsPane } from './agent-subagents-pane';
import { DraftCompaction } from './draft-compaction';
import { AgentMemoryPolicyPane } from './memory-policy-pane';

interface AgentConfigCategoryPanesProps {
  category: AgentConfigCategory;
  form: UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;
  orgId: string;
  activeAgent: Agent | null;
  showSubagents: boolean;
  isDelegate: boolean;
  graphDoc: StudioGraphDocument;
  graphDocRef: MutableRefObject<StudioGraphDocument>;
  graphTouchedRef: MutableRefObject<boolean>;
  setGraphDoc: (next: StudioGraphDocument) => void;
  capabilities: AgentCapabilitiesDraft;
  onCapabilitiesPatch: (patch: Partial<AgentCapabilitiesDraft>) => void;
  sharedSourceIds: string[];
  onSharedSourceIdsChange: (next: string[]) => void;
  sourceLevels: Record<string, AgentSourceLevel>;
  onSourceLevelsChange: (next: Record<string, AgentSourceLevel>) => void;
  onOpenSubagent: (agent: Agent) => void;
}
export function AgentConfigCategoryPanes({
  category,
  form,
  orgId,
  activeAgent,
  showSubagents,
  isDelegate,
  graphDoc,
  graphDocRef,
  graphTouchedRef,
  setGraphDoc,
  capabilities,
  onCapabilitiesPatch,
  sharedSourceIds,
  onSharedSourceIdsChange,
  sourceLevels,
  onSourceLevelsChange,
  onOpenSubagent,
}: AgentConfigCategoryPanesProps) {
  const permissions = useWatch({ control: form.control, name: 'permissions' });
  const selfAdministrationEnabled = useWatch({
    control: form.control,
    name: 'selfAdministrationEnabled',
  });
  const memoryStatus = useQuery(memoryStatusQuery(orgId));
  return (
    <div
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden',
        // category === 'graph' || category === 'identity' ? 'overflow-hidden' : 'pr-1',
      )}
    >
      <Pane
        sticky={false}
        className={cn(category === 'identity' ? 'min-h-0 flex-1 max-sm:flex-none' : 'hidden')}
        label="Identity"
        description="Name, role and system prompt of this agent."
      >
        <AgentIdentityPane form={form} orgId={orgId} agent={activeAgent} />
      </Pane>
      <div className={cn('flex flex-col gap-6', category !== 'access' && 'hidden')}>
        <Pane
          label="Shared sources"
          description="Folders this agent can see, and how much it can change them."
        >
          <AgentSourcesPane
            orgId={orgId}
            value={sharedSourceIds}
            levels={sourceLevels}
            onChange={onSharedSourceIdsChange}
            onLevelsChange={onSourceLevelsChange}
          />
        </Pane>
        <AgentGuardRulesPane form={form} orgId={orgId} />
        <Pane
          label="Rules"
          description="Always-allowed and denied exceptions. “Always” from Ask prompts lands here."
        >
          <AgentRulesPane orgId={orgId} agentId={activeAgent?.id ?? null} />
        </Pane>
      </div>
      <div className={cn(category !== 'autoMode' && 'hidden')}>
        <AgentAutoModePane form={form} orgId={orgId} />
      </div>
      <div className={cn(category !== 'modes' && 'hidden')}>
        <AgentModesPane
          form={form}
          orgId={orgId}
          activeAgent={activeAgent}
          active={category === 'modes'}
        />
      </div>
      <div className={cn(category !== 'capabilities' && 'hidden')}>
        <AgentCapabilitiesPane
          key={`capabilities-${activeAgent?.id ?? 'new'}`}
          orgId={orgId}
          agentId={activeAgent?.id ?? null}
          isDelegate={isDelegate}
          capabilities={capabilities.capabilities ?? {}}
          tools={capabilities.tools}
          enabledPlugins={capabilities.enabledPlugins ?? {}}
          mcpServers={capabilities.mcpServers ?? []}
          skills={capabilities.skills ?? []}
          permissions={permissions}
          onCapabilitiesChange={(nextCapabilities) => {
            onCapabilitiesPatch({ capabilities: nextCapabilities });
          }}
          onPermissionsChange={(next) => {
            form.setValue('permissions', next, { shouldDirty: true });
          }}
          selfAdministrationEnabled={selfAdministrationEnabled === true}
          onSelfAdministrationEnabledChange={(next) => {
            form.setValue('selfAdministrationEnabled', next, { shouldDirty: true });
          }}
          onToolsChange={(tools) => {
            onCapabilitiesPatch({ tools });
          }}
          onPluginsChange={(enabledPlugins) => {
            onCapabilitiesPatch({ enabledPlugins });
          }}
          onMcpChange={(mcpServers) => {
            onCapabilitiesPatch({ mcpServers });
          }}
          onSkillsChange={(skills) => {
            onCapabilitiesPatch({ skills });
          }}
        />
      </div>
      <div className={cn(category !== 'hooks' && 'hidden')}>
        <AgentHooksPane
          key={`hooks-${activeAgent?.id ?? 'new'}`}
          orgId={orgId}
          agentId={activeAgent?.id ?? ''}
          value={capabilities.hooks ?? []}
          permissions={permissions ?? undefined}
          mcpServers={capabilities.mcpServers ?? []}
          onChange={(hooks) => {
            onCapabilitiesPatch({ hooks });
          }}
        />
      </div>
      <div className={cn(category !== 'compaction' && 'hidden')}>
        <Pane
          label="Context"
          description="How oversized tool and subagent results are trimmed before entering the model context."
        >
          <div className="flex flex-col gap-4">
            <AgentContextFields control={form.control} orgId={orgId} />
          </div>
        </Pane>
        <DraftCompaction
          key={`compaction-${activeAgent?.id ?? 'new'}`}
          agent={activeAgent}
          onChange={(compaction) => {
            onCapabilitiesPatch({ compaction });
          }}
        />
      </div>
      <Controller
        control={form.control}
        name="memoryPolicy"
        render={({ field }) => (
          <div className={cn(category !== 'memory' && 'hidden')}>
            <AgentMemoryPolicyPane
              value={field.value ?? null}
              onChange={(next) => field.onChange(next)}
              embeddingsAvailable={memoryStatus.data?.embeddingsAvailable ?? null}
              orgId={orgId}
              agentId={activeAgent?.id ?? null}
            />
          </div>
        )}
      />
      <Pane
        className={cn(category !== 'limits' && 'hidden')}
        label="Limits"
        description="Budget limits for a single run."
      >
        <AgentLimitsPane form={form} />
      </Pane>
      <Pane
        className={cn(category !== 'execution' && 'hidden')}
        label="Execution"
        description="Where this agent runs."
      >
        <AgentExecutionPane
          form={form}
          activeAgent={activeAgent}
          capabilities={capabilities.capabilities ?? {}}
          tools={capabilities.tools}
        />
      </Pane>
      <IntegrationsSection category={category} orgId={orgId} activeAgent={activeAgent} />
      <AgentSubagentsSection
        category={category}
        orgId={orgId}
        activeAgent={activeAgent}
        showSubagents={showSubagents}
        enabledPlugins={capabilities.enabledPlugins ?? {}}
        onOpenSubagent={onOpenSubagent}
      />
      {category === 'graph' ? (
        <Pane
          sticky={false}
          className="min-h-0 flex-1"
          label="Graph"
          description="ReAct graph of this agent."
        >
          <AgentGraphPane
            value={graphDoc}
            agentName={activeAgent?.name}
            orgId={orgId}
            agentId={activeAgent?.id ?? null}
            agentTools={capabilities.tools}
            onChange={(next) => {
              graphTouchedRef.current = true;
              graphDocRef.current = next;
              setGraphDoc(next);
            }}
          />
        </Pane>
      ) : null}
    </div>
  );
}

function IntegrationsSection({
  category,
  orgId,
  activeAgent,
}: {
  category: AgentConfigCategory;
  orgId: string;
  activeAgent: Agent | null;
}) {
  if (category !== 'integrations') {
    return null;
  }
  if (!activeAgent || activeAgent.id === '' || !orgId) {
    return <UnsavedAgentHint text="Save the agent to manage MCP and A2A integrations." />;
  }
  return (
    <Pane
      label="Integrations"
      description="Connect external MCP and A2A clients with scoped bearer tokens."
    >
      <AgentIntegrationsPane
        key={`integrations-${activeAgent.id}`}
        orgId={orgId}
        agentId={activeAgent.id}
      />
    </Pane>
  );
}

function AgentSubagentsSection({
  category,
  orgId,
  activeAgent,
  showSubagents,
  enabledPlugins,
  onOpenSubagent,
}: {
  category: AgentConfigCategory;
  orgId: string;
  activeAgent: Agent | null;
  showSubagents: boolean;
  enabledPlugins: Record<string, boolean>;
  onOpenSubagent: (agent: Agent) => void;
}) {
  if (category !== 'subagents') {
    return null;
  }
  if (!showSubagents) {
    return null;
  }
  if (!activeAgent || activeAgent.id === '') {
    return <UnsavedAgentHint text="Save the agent to add subagents." />;
  }
  return (
    <AgentSubagentsPane
      orgId={orgId}
      parentId={activeAgent.id}
      enabledPlugins={enabledPlugins}
      onConfigure={onOpenSubagent}
    />
  );
}

function UnsavedAgentHint({ text }: { text: string }) {
  return (
    <p className="rounded-lg border border-dashed px-3 py-6 text-center text-muted-foreground text-sm">
      {text}
    </p>
  );
}
