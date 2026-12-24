import { Maximize2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { updateAgentInstructions } from '@/features/manage-agent';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { MarkdownEditor } from '@/shared/ui/markdown-editor';
import { toast } from '@/shared/ui/toast';
import { Section } from './section';

export function InstructionsSection({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(agent.instructions);
  const [saving, setSaving] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const editorScrollRef = useRef<HTMLDivElement>(null);
  const instructions = agent.instructions.trim();
  const dirty = draft !== agent.instructions;

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const measure = () => {
      setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight <= 2);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) {
      observer.observe(element.firstElementChild);
    }
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (editorScrollRef.current) {
        editorScrollRef.current.scrollTop = 0;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  function openDialog() {
    setDraft(agent.instructions);
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    try {
      await updateAgentInstructions(agent.orgId, agent.id, draft);
      toast.add({ title: 'Instructions saved', description: agent.name });
      setOpen(false);
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Could not save instructions',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section label="Instructions">
      <div
        className="relative rounded-lg border border-border/60 bg-foreground/[0.02]"
        data-testid="inspector-instructions"
      >
        <div
          ref={scrollRef}
          onScroll={(event) => {
            const element = event.currentTarget;
            setAtBottom(element.scrollHeight - element.scrollTop - element.clientHeight <= 2);
          }}
          className="max-h-36 overflow-y-auto overscroll-contain rounded-lg px-2 py-1.5 pr-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <p className="whitespace-pre-wrap break-words text-[11px] text-foreground/80 leading-relaxed">
            {instructions || <span className="text-muted-foreground">No instructions yet.</span>}
          </p>
        </div>
        {!atBottom ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-2 bottom-px left-px h-7 rounded-b-lg bg-gradient-to-t from-background via-background/70 to-transparent"
          />
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="absolute top-1 right-1 size-5 bg-background/70 text-muted-foreground backdrop-blur-sm"
          aria-label="Open instructions"
          title="Open instructions"
          data-testid="inspector-instructions-expand"
          onClick={openDialog}
        >
          <Maximize2Icon className="size-3" />
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          layoutKey="agent-instructions"
          focusPopup
          className="flex h-[min(80dvh,40rem)] flex-col sm:max-w-2xl"
          data-testid="inspector-instructions-dialog"
        >
          <DialogHeader className="pr-6">
            <DialogTitle>Instructions</DialogTitle>
            <DialogDescription>{agent.name}</DialogDescription>
          </DialogHeader>
          <div
            ref={editorScrollRef}
            className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-muted/20 p-3"
          >
            <MarkdownEditor
              value={draft}
              onChange={setDraft}
              placeholder="Write agent instructions…"
              testId="inspector-instructions-editor"
            />
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !dirty}
              data-testid="inspector-instructions-save"
              onClick={() => {
                void save();
              }}
            >
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
