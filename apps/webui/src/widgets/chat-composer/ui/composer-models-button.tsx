import { isModelBearingNode } from 'harnesys/domain';
import { BrainIcon } from 'lucide-react';
import type { Agent } from '@/entities/agent';
import { NodeModelRow } from '@/features/manage-agent';
import { InputGroupButton } from '@/shared/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

export function ComposerModelsButton({ agent }: { agent: Agent | null }) {
  if (!agent) {
    return null;
  }
  const entries = Object.entries(agent.graph.nodes).filter(([, node]) => isModelBearingNode(node));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            aria-label="Agent models"
            title="Agent models"
            data-testid="composer-models"
          />
        }
      >
        <BrainIcon />
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-80 p-3">
        <div className="flex items-center justify-between pb-2">
          <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Models
          </span>
          {entries.length > 1 ? (
            <span className="font-mono text-[10px] text-muted-foreground/70">{entries.length}</span>
          ) : null}
        </div>
        {entries.length === 0 ? (
          <p className="px-1.5 text-[11px] text-muted-foreground leading-snug">
            Set a model on the graph default node to chat.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {entries.map(([nodeId, node]) => (
              <NodeModelRow key={nodeId} agent={agent} nodeId={nodeId} node={node} />
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
