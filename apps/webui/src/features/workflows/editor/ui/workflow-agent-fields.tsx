import type { ActorPublic, AgentNode } from '@harnesys/contracts';
import { DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ActorPicker, actorPickerGroups } from '@/entities/actor';
import { type Agent, AgentRecordAvatar } from '@/entities/agent';
import { orgActorsQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgModePresetsQuery } from '@/shared/api/org-mode-presets';
import { effectiveSkillsQuery } from '@/shared/api/org-skills';
import type { WorkflowAgentOption } from '../model/workflow-editor-types';
import { WorkflowAgentSkillsField } from './workflow-agent-skills-field';
import { PromptCodeField } from './workflow-code-field';
import { SchemaInspectorField } from './workflow-inspector-data-fields';
import {
  InspectorField,
  InspectorSection,
  SelectInspectorField,
  type SelectOption,
} from './workflow-inspector-fields';

const AGENT_DEFAULT_MODE = '__agent_default__';

function syntheticAgentActor(id: string, displayName: string): ActorPublic {
  return {
    id,
    agentId: id,
    kind: 'agent',
    displayName,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    presence: null,
    lastSeenAt: null,
    assignable: true,
    units: [],
    openAssignments: null,
    owner: null,
  };
}

function agentActorsOf(
  agents: readonly WorkflowAgentOption[],
  nodeAgentId: string,
  actors: readonly ActorPublic[],
): ActorPublic[] {
  const byAgentId = new Map<string, ActorPublic>();
  for (const actor of actors) {
    if (actor.kind === 'agent' && actor.agentId) {
      byAgentId.set(actor.agentId, actor);
    }
  }
  const listed = new Set(agents.map((entry) => entry.id));
  const result: ActorPublic[] = agents.map(
    (entry) => byAgentId.get(entry.id) ?? syntheticAgentActor(entry.id, entry.name),
  );
  if (!listed.has(nodeAgentId)) {
    result.push(
      byAgentId.get(nodeAgentId) ??
        syntheticAgentActor(nodeAgentId, `Unknown agent ${nodeAgentId.slice(0, 8)}…`),
    );
  }
  return result;
}

function agentDefaultModeLabel(
  agent: Agent | undefined,
  presets: ReadonlyArray<{ id: string; name: string }>,
): string {
  const defaultModeId = agent?.defaultModeId;
  if (!defaultModeId) {
    return 'Agent default';
  }
  if (defaultModeId === DEFAULT_MODE_ID) {
    return 'Agent default (Default)';
  }
  const name =
    agent?.modes.find((mode) => mode.id === defaultModeId)?.name ??
    presets.find((preset) => preset.id === defaultModeId)?.name;
  return name === undefined ? 'Agent default' : `Agent default (${name})`;
}

export function AgentGeneralFields({
  node,
  agents,
  agent,
  orgId,
  onChange,
}: {
  node: AgentNode;
  agents: readonly WorkflowAgentOption[];
  agent: Agent | undefined;
  orgId?: string;
  onChange: (node: AgentNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const actorsQuery = useQuery({
    ...orgActorsQuery(activeOrgId),
    enabled: Boolean(activeOrgId),
  });
  const presetsQuery = useQuery({
    ...orgModePresetsQuery(activeOrgId),
    enabled: Boolean(activeOrgId) && Boolean(agent),
  });
  const agentActors = agentActorsOf(agents, node.agentId, actorsQuery.data?.items ?? []);
  const groups = actorPickerGroups(agentActors);
  const selectedActor = agentActors.find((actor) => (actor.agentId ?? actor.id) === node.agentId);
  const presets = presetsQuery.data?.items ?? [];
  const modeItems: SelectOption[] = [
    { value: AGENT_DEFAULT_MODE, label: agentDefaultModeLabel(agent, presets) },
    ...(agent === undefined
      ? []
      : [
          { value: DEFAULT_MODE_ID, label: 'Default' },
          ...agent.modes.map((mode) => ({ value: mode.id, label: mode.name })),
        ]),
    ...presets
      .filter(
        (preset) =>
          preset.id !== DEFAULT_MODE_ID &&
          agent?.modes.every((mode) => mode.id !== preset.id) !== false,
      )
      .map((preset) => ({ value: preset.id, label: preset.name })),
  ];
  if (node.modeId !== undefined && !modeItems.some((item) => item.value === node.modeId)) {
    modeItems.push({ value: node.modeId, label: `${node.modeId} (unavailable)` });
  }
  return (
    <div className="flex flex-col gap-2.5" data-testid="wf-node-agent-general">
      <InspectorField
        label="Agent"
        htmlFor="wf-node-agent-id"
        description="The agent definition this step runs. Its instructions, skills, MCP servers and dependencies apply."
      >
        <ActorPicker
          groups={groups}
          value={selectedActor ?? null}
          placeholder="Select agent"
          searchPlaceholder="Search agents"
          emptyText="No agents found"
          testId="wf-node-agent-id"
          triggerClassName="h-8 min-h-8 py-0 text-xs"
          onSelect={(entry) => {
            if (entry.kind !== 'actor' || entry.actor.kind !== 'agent') {
              return;
            }
            const nextAgentId = entry.actor.agentId ?? entry.actor.id;
            if (nextAgentId !== node.agentId) {
              onChange({ ...node, agentId: nextAgentId });
            }
          }}
        />
      </InspectorField>
      <SelectInspectorField
        id="wf-node-agent-mode"
        label="Mode"
        value={node.modeId ?? AGENT_DEFAULT_MODE}
        items={modeItems}
        description="Mode instructions, tools, permissions and force-loaded skills apply to this step. Agent default uses the agent's configured mode."
        onChange={(value) => {
          if (value === AGENT_DEFAULT_MODE) {
            const { modeId: _modeId, ...rest } = node;
            onChange(rest);
            return;
          }
          onChange({ ...node, modeId: value });
        }}
      />
      {agent && agent.id === node.agentId ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/25 px-2 py-2"
          data-testid="wf-node-agent-summary"
        >
          <AgentRecordAvatar agent={agent} size="md" className="size-7 rounded-lg text-[10px]" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-[11px] leading-tight">
              {agent.role || 'Agent'}
            </p>
            <p className="truncate pt-0.5 font-mono text-[10px] text-muted-foreground leading-snug">
              {agent.primaryModel
                ? `${agent.primaryModel.provider}/${agent.primaryModel.model}`
                : 'No default model set'}
              {agent.primaryModel?.effort ? ` · ${agent.primaryModel.effort}` : ''}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentPromptFields({
  node,
  variables,
  orgId,
  onChange,
}: {
  node: AgentNode;
  variables: readonly string[];
  orgId?: string;
  onChange: (node: AgentNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const skillsQuery = useQuery({
    ...effectiveSkillsQuery(activeOrgId, node.agentId),
    enabled: Boolean(activeOrgId) && Boolean(node.agentId),
  });
  const selected = node.skills ?? [];
  const catalog = (skillsQuery.data?.skills ?? [])
    .filter((skill) => skill.loadable)
    .map((skill) => skill.name);
  return (
    <div className="flex flex-col gap-4" data-testid="wf-node-agent-prompt-section">
      <PromptCodeField
        id="wf-node-agent-prompt"
        label="Prompt"
        value={node.prompt}
        variables={variables}
        description="Template rendered for this step. Available variables are listed below."
        onChange={(value) => onChange({ ...node, prompt: value })}
      />
      <InspectorSection label="Requested skills">
        <WorkflowAgentSkillsField
          values={selected}
          options={catalog}
          pending={skillsQuery.isPending}
          error={skillsQuery.isError}
          emptyText="No loadable skills are available to this agent."
          onChange={(next) => {
            if (next.length === 0) {
              const { skills: _skills, ...rest } = node;
              onChange(rest);
              return;
            }
            onChange({ ...node, skills: next });
          }}
        />
        <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
          Sent with the step prompt like a composer skill mention: the agent gets a requested-skills
          block and must load each with load_skill before answering.
        </p>
      </InspectorSection>
      <SchemaInspectorField
        id="wf-node-agent-output-schema"
        label="Output schema"
        value={node.outputSchema}
        onChange={(value) => onChange({ ...node, outputSchema: value })}
      />
    </div>
  );
}
