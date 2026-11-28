import { MAX_CHARS, MAX_ENTRIES } from '../../constants.ts';
import type { SkillSummary } from '../../domain/skill.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
export function resolveAllowedSkillName(
  requested: string,
  allowed: ReadonlySet<string>,
): string | undefined {
  if (allowed.has(requested)) {
    return requested;
  }
  const matches: string[] = [];
  for (const name of allowed) {
    if (name.endsWith(`:${requested}`)) {
      matches.push(name);
    }
  }
  return matches.length === 1 ? matches[0] : undefined;
}
export function filterSkills(
  registry: SkillRegistry,
  allowlist: string[] | undefined,
): SkillRegistry {
  if (!allowlist) {
    return registry;
  }
  const allowed = new Set(allowlist);
  return {
    list() {
      return Promise.resolve(registry.list()).then((list) =>
        list.filter((s) => allowed.has(s.name)),
      );
    },
    load(name: string) {
      const resolved = resolveAllowedSkillName(name, allowed);
      if (resolved === undefined) {
        throw new Error(`unknown skill: ${name}`);
      }
      return registry.load(resolved);
    },
    loadFile(name: string, relPath: string) {
      const resolved = resolveAllowedSkillName(name, allowed);
      if (resolved === undefined) {
        throw new Error(`unknown skill: ${name}`);
      }
      return registry.loadFile(resolved, relPath);
    },
    reload() {
      return registry.reload();
    },
  };
}
function skillCatalogLine(s: SkillSummary): string {
  return s.whenToUse
    ? `- ${s.name}: ${s.description} (when: ${s.whenToUse})`
    : `- ${s.name}: ${s.description}`;
}
export function skillCatalogEntries(
  skills: SkillSummary[],
): Array<{ name: string; chars: number }> {
  return skills.slice(0, MAX_ENTRIES).map((s) => ({
    name: s.name,
    chars: skillCatalogLine(s).length + 1,
  }));
}
function renderSkillsCatalog(skills: SkillSummary[], kept: number): string {
  const lines = [
    '## Available skills',
    'Catalog (full text via load_skill):',
    ...skills.slice(0, kept).map(skillCatalogLine),
  ];
  if (skills.length > kept) {
    lines.push(`+${skills.length - kept} more (raise the limit or trim skills)`);
  }
  return lines.join('\n');
}
export function formatSkillsCatalog(skills: SkillSummary[]): string {
  if (skills.length === 0) {
    return '';
  }
  let kept = Math.min(skills.length, MAX_ENTRIES);
  let text = renderSkillsCatalog(skills, kept);
  while (kept > 1 && text.length > MAX_CHARS) {
    kept -= 1;
    text = renderSkillsCatalog(skills, kept);
  }
  return text;
}
