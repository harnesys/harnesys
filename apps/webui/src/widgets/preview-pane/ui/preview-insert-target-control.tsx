import { CheckIcon, MessageSquareTextIcon } from 'lucide-react';
import { useState } from 'react';
import { type Agent, AgentRecordAvatar } from '@/entities/agent';
import { cn } from '@/shared/lib/utils';
import { VIEWER_TOOLBAR_BUTTON } from '@/shared/ui/file-viewer-toolbar';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import type { PreviewInsertThreadGroup } from '../model/use-preview-insert-target';

export interface PreviewInsertTargetControlProps {
  threadGroups: PreviewInsertThreadGroup[];
  selectedAgent: Agent | null;
  selectedThreadId: string | null;
  selectedAgentName: string | null;
  selectedThreadTitle: string | null;
  setThread: (threadId: string) => void;
}

export function PreviewInsertTargetControl({
  threadGroups,
  selectedAgent,
  selectedThreadId,
  selectedAgentName,
  selectedThreadTitle,
  setThread,
}: PreviewInsertTargetControlProps) {
  const [open, setOpen] = useState(false);
  let buttonTitle = 'Choose chat target';
  if (selectedAgentName) {
    buttonTitle = selectedThreadTitle
      ? `Insert into chat: ${selectedAgentName} · ${selectedThreadTitle}`
      : `Insert into chat: ${selectedAgentName} (no thread)`;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            title={buttonTitle}
            aria-label={buttonTitle}
            data-testid="preview-insert-target"
            className={cn(VIEWER_TOOLBAR_BUTTON, open && 'bg-accent text-foreground')}
          />
        }
      >
        {selectedAgent ? (
          <AgentRecordAvatar agent={selectedAgent} size="sm" title={selectedAgent.name} />
        ) : (
          <MessageSquareTextIcon className="size-3.5" aria-hidden="true" />
        )}
      </PopoverTrigger>
      <PopoverContent
        align="center"
        side="top"
        sideOffset={6}
        className="max-h-80 w-80 overflow-y-auto p-1.5"
        data-testid="preview-insert-target-popover"
      >
        <div className="px-2 py-1 font-medium text-[11px] text-muted-foreground uppercase">
          Insert into chat
        </div>
        {selectedAgent ? (
          <div className="mb-1 flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-xs">
            <AgentRecordAvatar agent={selectedAgent} size="sm" title={selectedAgent.name} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{selectedAgent.name}</div>
              {selectedThreadTitle ? (
                <div className="truncate text-[11px] text-muted-foreground">
                  {selectedThreadTitle}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
        <div className="px-2 py-1 font-medium text-[11px] text-muted-foreground uppercase">
          Threads
        </div>
        {threadGroups.length === 0 ? (
          <p className="px-2 py-1.5 text-muted-foreground text-xs">
            No threads in this organization
          </p>
        ) : (
          <div className="space-y-1.5">
            {threadGroups.map(({ agent, threads }) => (
              <section key={agent.id} aria-label={agent.name}>
                <div className="flex items-center gap-2 px-2 py-1 font-medium text-muted-foreground text-xs">
                  <AgentRecordAvatar agent={agent} size="sm" title={agent.name} />
                  <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                </div>
                <div className="space-y-0.5">
                  {threads.map((thread) => {
                    const selected = thread.id === selectedThreadId;
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        aria-pressed={selected}
                        title={thread.title}
                        data-testid={`preview-insert-thread-${thread.id}`}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-md py-1.5 pr-2 pl-7 text-left text-xs transition-colors hover:bg-accent',
                          selected && 'bg-accent text-foreground',
                        )}
                        onClick={() => {
                          setThread(thread.id);
                          setOpen(false);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                        {selected ? (
                          <CheckIcon className="size-3.5 shrink-0 text-live" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
