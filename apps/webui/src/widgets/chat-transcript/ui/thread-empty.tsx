import { MessagesSquareIcon } from 'lucide-react';
import type { Agent } from '@/entities/agent';
import { useThreadStore } from '@/entities/thread';
import { useAgentThreads } from '@/features/desk';
import { useOpenThreadTab } from '@/features/ide';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import {
  CategoryLanding,
  CategoryLandingDescription,
  CategoryLandingEyebrow,
  CategoryLandingList,
  CategoryLandingListItem,
  CategoryLandingSectionLabel,
  CategoryLandingTitle,
} from '@/shared/ui/category-landing';
import { AgentBulletList } from './agent-bullet-list';
import { AssistantEmptyThread } from './assistant-empty-thread';

const MAX_RECENT_THREADS = 3;

export function ThreadEmpty({
  agent,
  threadId,
  assistant = false,
}: {
  agent: Agent | null;
  threadId: string;
  assistant?: boolean;
}) {
  const timeZone = useOrgTimeZone();
  const openThreadTab = useOpenThreadTab();
  const thread = useThreadStore((state) => state.byId(threadId));
  const recentThreads = useAgentThreads(agent?.id ?? null)
    .filter((item) => item.id !== threadId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_RECENT_THREADS);
  if (!agent) {
    return (
      <CategoryLanding data-testid="chat-empty-thread" className="fade-in animate-in duration-200">
        <CategoryLandingEyebrow>
          {thread?.kind === 'direct' ? 'DIRECT MESSAGE' : 'CHANNEL'}
        </CategoryLandingEyebrow>
        <CategoryLandingTitle>{thread?.title ?? 'New conversation'}</CategoryLandingTitle>
        <CategoryLandingDescription>
          This is the start of the conversation. Messages are visible to the people and agents in
          this thread.
        </CategoryLandingDescription>
      </CategoryLanding>
    );
  }
  if (assistant) {
    return <AssistantEmptyThread agent={agent} threadId={threadId} />;
  }
  return (
    <CategoryLanding data-testid="chat-empty-thread" className="fade-in animate-in duration-200">
      <CategoryLandingEyebrow>READY</CategoryLandingEyebrow>
      <CategoryLandingTitle>{agent.name} is on the floor</CategoryLandingTitle>
      <CategoryLandingDescription>{agent.instructions}</CategoryLandingDescription>
      <div className="mt-6 grid min-w-0 grid-cols-1 items-start gap-x-8 gap-y-5 sm:mt-8 sm:gap-y-7 md:grid-cols-2">
        <AgentBulletList key={agent.id} agent={agent} threadId={threadId} />
        <section className="min-w-0">
          <div className="mb-2.5 flex h-6 items-center">
            <CategoryLandingSectionLabel icon={<MessagesSquareIcon />} className="mb-0">
              Recent threads
            </CategoryLandingSectionLabel>
          </div>
          {recentThreads.length > 0 ? (
            <CategoryLandingList>
              {recentThreads.map((thread) => (
                <CategoryLandingListItem
                  key={thread.id}
                  icon={<MessagesSquareIcon />}
                  title={thread.title}
                  subtitle={formatDayTime(thread.updatedAt, timeZone)}
                  onClick={() => {
                    openThreadTab(agent.orgId, agent.id, thread.id);
                  }}
                />
              ))}
            </CategoryLandingList>
          ) : (
            <p className="rounded-md border border-dashed px-3 py-2.5 text-muted-foreground text-sm leading-snug">
              No recent threads yet. Earlier threads with {agent.name} show up here.
            </p>
          )}
        </section>
      </div>
    </CategoryLanding>
  );
}
