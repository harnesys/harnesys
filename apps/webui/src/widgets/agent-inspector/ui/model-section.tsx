import type { Node } from 'harnesys';
import { isModelBearingNode } from 'harnesys/domain';
import type { Agent } from '@/entities/agent';
import { NodeModelRow } from '@/features/manage-agent';
import { Section } from './section';

interface ModelNodeEntry {
  id: string;
  node: Node;
}

export function ModelSection({ agent }: { agent: Agent }) {
  const entries: ModelNodeEntry[] = Object.entries(agent.graph.nodes)
    .filter(([, node]) => isModelBearingNode(node))
    .map(([id, node]) => ({ id, node }));
  if (entries.length === 0) {
    return (
      <Section label="Model">
        <div className="flex flex-col gap-0.5 px-1.5">
          <p className="truncate font-mono text-[11px] text-muted-foreground">No model assigned</p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            Set a model on the graph default node to chat.
          </p>
        </div>
      </Section>
    );
  }
  return (
    <Section label="Model" hint={entries.length > 1 ? String(entries.length) : undefined}>
      <div className="flex flex-col gap-3">
        {entries.map((entry) => (
          <NodeModelRow key={entry.id} agent={agent} nodeId={entry.id} node={entry.node} />
        ))}
      </div>
    </Section>
  );
}
