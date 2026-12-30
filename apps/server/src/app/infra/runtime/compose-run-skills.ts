import type { SkillRegistry } from 'harnesys';
import { composeSkillRegistries } from 'harnesys';
import { FsSkillRegistry } from 'harnesys/adapters/node';
import { SourceSkillsPort } from '../../domain/skills/source-skills.port.ts';

export interface RunSourceRef {
  id: string;
  name: string;
  root: string;
}

export interface ComposeRunSkillsInput {
  orgSkills: SkillRegistry;
  discovery: SourceSkillsPort;
  sources: RunSourceRef[];
  autoLoad: boolean;
  /** Root of the run starter's personal skills directory, when the run has a user. */
  personalSkillsRoot?: string;
}

export async function composeRunSkills(input: ComposeRunSkillsInput): Promise<SkillRegistry> {
  const registries: SkillRegistry[] = [input.orgSkills];
  if (input.personalSkillsRoot !== undefined) {
    registries.push(new FsSkillRegistry({ roots: [input.personalSkillsRoot], origin: 'personal' }));
  }
  if (input.autoLoad && input.sources.length > 0) {
    const ordered = [...input.sources].sort((a, b) => a.name.localeCompare(b.name));
    for (const source of ordered) {
      const scan = await input.discovery.scan(source.root);
      registries.push(
        new FsSkillRegistry({
          roots: [],
          skillDirs: scan.skillDirs.map((dir) => dir.dir),
          origin: 'source',
        }),
      );
    }
  }
  if (registries.length === 1) {
    return input.orgSkills;
  }
  return composeSkillRegistries(registries);
}
