import { PencilIcon, PlusIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  AGENT_BULLETS_LIMIT,
  type Agent,
  agentStarters,
  loadStoredAgentBullets,
  writeAgentBullets,
} from '@/entities/agent';
import { sendMessage } from '@/features/send-message';
import { Button } from '@/shared/ui/button';
import { CategoryLandingSectionLabel } from '@/shared/ui/category-landing';
import { Textarea } from '@/shared/ui/textarea';

export function AgentBulletList({
  agent,
  threadId,
  starters,
  editable = true,
}: {
  agent: Agent;
  threadId: string;
  starters?: string[];
  editable?: boolean;
}) {
  const [bullets, setBullets] = useState<string[]>(() => {
    if (starters) {
      return [...starters];
    }
    return loadStoredAgentBullets(agent) ?? agentStarters(agent);
  });
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  if (!editable && bullets.length === 0) {
    return null;
  }
  const atLimit = bullets.length >= AGENT_BULLETS_LIMIT;
  return (
    <section className="min-w-0">
      <div className="mb-2.5 flex h-6 items-center justify-between gap-2">
        <CategoryLandingSectionLabel className="mb-0">Start with</CategoryLandingSectionLabel>
        {editable && !adding ? (
          <Button
            variant="ghost"
            size="xs"
            className="-mr-1.5 text-muted-foreground"
            disabled={atLimit}
            title={atLimit ? `Up to ${AGENT_BULLETS_LIMIT} bullets` : 'Add bullet'}
            onClick={() => {
              setEditIndex(null);
              setAdding(true);
            }}
          >
            <PlusIcon />
            Add bullet
          </Button>
        ) : null}
      </div>
      {bullets.length === 0 && !adding ? (
        <p className="rounded-md border border-dashed px-3 py-2.5 text-muted-foreground text-sm leading-snug">
          No bullets yet. Add one here, or save any message as a bullet.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {bullets.map((bullet, index) =>
            index === editIndex ? (
              <BulletEditor
                key={bullet}
                initialText={bullet}
                onCommit={(next) => {
                  setEditIndex(null);
                  const text = next.trim();
                  if (text === bullet) {
                    return;
                  }
                  setBullets(
                    writeAgentBullets(
                      agent,
                      text
                        ? bullets.map((item, i) => (i === index ? text : item))
                        : bullets.filter((_, i) => i !== index),
                    ),
                  );
                }}
                onCancel={() => {
                  setEditIndex(null);
                }}
              />
            ) : (
              <div
                key={bullet}
                className="group/bullet relative w-full rounded-lg border border-transparent bg-background/45 backdrop-blur-[1px] transition-colors focus-within:border-live/30 hover:border-border/70 hover:bg-background/70"
              >
                <button
                  type="button"
                  onClick={() => {
                    void sendMessage({ threadId, content: bullet }).catch(() => {});
                  }}
                  className="w-full whitespace-pre-line px-3 py-2.5 pr-14 text-left text-sm leading-snug"
                >
                  {bullet}
                </button>
                {editable ? (
                  <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 gap-0.5 opacity-0 transition-opacity group-focus-within/bullet:opacity-100 group-hover/bullet:opacity-100">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:bg-transparent hover:text-foreground"
                      onClick={() => {
                        setAdding(false);
                        setEditIndex(index);
                      }}
                      aria-label="Edit bullet"
                      title="Edit bullet"
                    >
                      <PencilIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:bg-transparent hover:text-foreground"
                      onClick={() => {
                        setBullets(
                          writeAgentBullets(
                            agent,
                            bullets.filter((_, i) => i !== index),
                          ),
                        );
                      }}
                      aria-label="Remove bullet"
                      title="Remove bullet"
                    >
                      <XIcon />
                    </Button>
                  </div>
                ) : null}
              </div>
            ),
          )}
          {adding ? (
            <BulletEditor
              key="new-bullet"
              initialText=""
              onCommit={(next) => {
                setAdding(false);
                const text = next.trim();
                if (text) {
                  setBullets(writeAgentBullets(agent, [...bullets, text]));
                }
              }}
              onCancel={() => {
                setAdding(false);
              }}
            />
          ) : null}
        </div>
      )}
    </section>
  );
}

function BulletEditor({
  initialText,
  onCommit,
  onCancel,
}: {
  initialText: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initialText);
  const settled = useRef(false);
  function commit(): void {
    if (!settled.current) {
      settled.current = true;
      onCommit(draft);
    }
  }
  function cancel(): void {
    if (!settled.current) {
      settled.current = true;
      onCancel();
    }
  }
  return (
    <Textarea
      ref={(el) => {
        el?.focus();
      }}
      rows={1}
      value={draft}
      placeholder="What should this agent offer first?"
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          commit();
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        }
      }}
      onBlur={commit}
      className="min-h-0 rounded-lg border-live/40 bg-background/70 px-3 py-2.5 text-sm leading-snug focus-visible:ring-2 focus-visible:ring-live/20"
    />
  );
}
