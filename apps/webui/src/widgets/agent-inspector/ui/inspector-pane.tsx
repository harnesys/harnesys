import type { Agent } from '@/entities/agent';
import { useDesk } from '@/features/desk';
import { AgentScorecardsSection } from '@/features/eval-bench/scorecards/ui/eval-agent-scorecards';
import { McpInspector } from './mcp-inspector';
import { ModelSection } from './model-section';
import { PlanInspector } from './plan-inspector';
import { Section } from './section';
import { SkillsInspector } from './skills-inspector';

export function InspectorPane({ agent }: { agent: Agent }) {
  const { project } = useDesk();
  return (
    <>
      <PlanInspector />
      <ModelSection agent={agent} />
      <SkillsInspector agent={agent} />
      <McpInspector agent={agent} />
      <AgentScorecardsSection orgId={agent.orgId} agentId={agent.id} />

      {project ? (
        <Section label="Project">
          <div className="flex flex-col gap-0.5 px-1.5">
            <p className="truncate font-medium text-[12px] leading-tight">{project.name}</p>
            <p
              className="break-all font-mono text-[10px] text-muted-foreground leading-snug"
              title={project.path ?? undefined}
            >
              {project.path}
            </p>
          </div>
        </Section>
      ) : null}
    </>
  );
}
