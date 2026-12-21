import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgSkillsQuery } from '@/shared/api/org-skills';
import { Skeleton } from '@/shared/ui/skeleton';
import { Section, SectionEmpty } from './section';

export function SkillsInspector({ agent }: { agent: Agent }) {
  const orgId = getActiveOrgId();
  const query = useQuery({
    ...orgSkillsQuery(orgId ?? ''),
    enabled: Boolean(orgId),
  });
  const catalog = query.data?.skills ?? [];
  const names = [
    ...new Set(catalog.map((skill) => skill.name).filter((name) => agent.skills.includes(name))),
  ];
  let content: ReactNode;
  if (query.isPending) {
    content = (
      <div className="flex flex-col gap-1.5 px-1.5">
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    );
  } else if (names.length === 0) {
    content = (
      <SectionEmpty>
        {catalog.length === 0
          ? 'No skills in this workspace.'
          : 'No skills recommended to this agent.'}
      </SectionEmpty>
    );
  } else {
    content = (
      <p className="break-words px-1.5 font-mono text-[10px] text-foreground/70 leading-relaxed">
        {names.join(', ')}
      </p>
    );
  }
  return (
    <Section label="Recommended skills" hint={names.length > 0 ? String(names.length) : undefined}>
      {content}
    </Section>
  );
}
