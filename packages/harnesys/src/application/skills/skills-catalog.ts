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
