import type { Agent } from '@/entities/agent';
import { ASSISTANT_FALLBACK_STARTERS } from '@/features/onboarding/model/onboarding-copy';
import {
  CategoryLanding,
  CategoryLandingDescription,
  CategoryLandingEyebrow,
  CategoryLandingTitle,
} from '@/shared/ui/category-landing';
import { AgentBulletList } from './agent-bullet-list';

const ASSISTANT_DESCRIPTION =
  'Ask me anything about Harnesys. I can walk you through agents, projects, automations and settings, and help you set things up.';

export function AssistantEmptyThread({ agent, threadId }: { agent: Agent; threadId: string }) {
  return (
    <CategoryLanding data-testid="chat-empty-thread" className="fade-in animate-in duration-200">
      <CategoryLandingEyebrow>ASSISTANT</CategoryLandingEyebrow>
      <CategoryLandingTitle>{agent.name} can help</CategoryLandingTitle>
      <CategoryLandingDescription>{ASSISTANT_DESCRIPTION}</CategoryLandingDescription>
      <div className="mt-8">
        <AgentBulletList
          key={agent.id}
          agent={agent}
          threadId={threadId}
          starters={ASSISTANT_FALLBACK_STARTERS}
          editable={false}
        />
      </div>
    </CategoryLanding>
  );
}
