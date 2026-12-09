import type { AgentDefinition, CapabilitySet } from 'harnesys';

export function effectiveSkillsOf(definition: AgentDefinition, set: CapabilitySet): string[] {
  const skills = new Set(definition.skills ?? []);
  for (const name of set.skills) {
    skills.add(name);
  }
  return [...skills].sort();
}
