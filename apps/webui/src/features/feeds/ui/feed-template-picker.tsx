import type { FeedEventDescriptor, FeedTemplate } from '@harnesys/contracts';
import { CheckIcon, ChevronDownIcon, SparklesIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { resolveFeedIcon } from '../model/feed-icons';
import { describeFeedRule } from '../model/feed-rules-helpers';

export function FeedTemplatePicker({
  templates,
  events,
  selectedTemplateId,
  onPick,
}: {
  templates: readonly FeedTemplate[];
  events: readonly FeedEventDescriptor[];
  selectedTemplateId: string | null;
  onPick: (template: FeedTemplate) => void;
}) {
  const [open, setOpen] = useState(false);
  if (templates.length === 0) {
    return null;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            data-testid="feed-template-trigger"
          />
        }
      >
        <SparklesIcon className="size-3.5" aria-hidden />
        Start from a template
        <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 max-w-(--available-width) p-1.5">
        <div className="space-y-1" data-testid="feed-template-popover">
          <div className="px-1.5 pt-0.5 pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
            Templates
          </div>
          <div className="grid max-h-72 grid-cols-1 gap-1 overflow-y-auto">
            {templates.map((template) => {
              const TemplateIcon = resolveFeedIcon(template.icon);
              const selected = selectedTemplateId === template.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`feed-template-${template.id}`}
                  onClick={() => {
                    onPick(template);
                    setOpen(false);
                  }}
                  className={`flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-primary/60 bg-primary/5'
                      : 'border-transparent hover:bg-muted/60'
                  }`}
                >
                  <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                    <TemplateIcon className="size-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-xs">{template.title}</span>
                      {selected ? (
                        <CheckIcon className="size-3 shrink-0 text-primary" aria-hidden />
                      ) : null}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[11px] text-muted-foreground leading-snug">
                      {template.description}
                    </span>
                    <span className="mt-1 block truncate text-[10px] text-muted-foreground/80">
                      {describeFeedRule(template.rules, events)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
