import { useQuery } from '@tanstack/react-query';
import { useSelectedAgent } from '@/features/desk';
import { getActiveOrgId } from '@/shared/api/active-org';
import { effectiveSkillsQuery, orgSkillsQuery } from '@/shared/api/org-skills';
import { isValidEntityRef } from '@/shared/lib/entity-kinds';
export interface SkillOption {
  name: string;
  description: string;
  editable?: boolean;
}
export interface ComposerSkillOptions {
  options: SkillOption[];
  loading: boolean;
}
export function useComposerSkillOptions(): ComposerSkillOptions {
  const agent = useSelectedAgent();
  const orgId = getActiveOrgId();
  const skillsQuery = useQuery({
    ...effectiveSkillsQuery(orgId ?? '', agent?.id ?? ''),
    enabled: Boolean(orgId) && Boolean(agent?.id),
  });
  const options = (skillsQuery.data?.skills ?? [])
    .filter((skill) => skill.loadable && isValidEntityRef('skill', skill.name))
    .map((skill) => ({
      name: skill.name,
      description: skill.description,
      editable: skill.origin.kind === 'org',
    }));
  return { options, loading: skillsQuery.isPending };
}

export function useComposerOrgSkillOptions(): ComposerSkillOptions {
  const orgId = getActiveOrgId();
  const skillsQuery = useQuery({
    ...orgSkillsQuery(orgId ?? ''),
    enabled: Boolean(orgId),
  });
  const options = (skillsQuery.data?.skills ?? [])
    .filter((skill) => skill.origin.kind === 'org' && skill.loadable)
    .map((skill) => ({
      name: skill.name,
      description: skill.description,
      editable: skill.origin.kind === 'org',
    }));
  return { options, loading: skillsQuery.isPending };
}
