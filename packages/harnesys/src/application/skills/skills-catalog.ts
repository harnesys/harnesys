import { MAX_CHARS, MAX_ENTRIES } from '../../constants.ts';
import type { SkillSummary } from '../../domain/skill.ts';
import type { SkillRegistry } from '../../ports/skills.ts';
import type { SkillCatalogEntry } from '../llm-request-plan.ts';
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
interface CatalogRow {
  name: string;
  line: string;
}
function catalogRows(skills: SkillSummary[], kept: number): CatalogRow[] {
  return skills.slice(0, kept).map((s) => ({ name: s.name, line: skillCatalogLine(s) }));
}
function clipCatalogLine(line: string, maxChars: number): string {
  if (line.length <= maxChars) {
    return line;
  }
  const clipped = line.slice(0, Math.max(0, maxChars - 1));
  const last = clipped.charCodeAt(clipped.length - 1);
  const safe = last >= 0xd800 && last <= 0xdbff ? clipped.slice(0, -1) : clipped;
  return `${safe}…`;
}
function renderSkillsCatalog(rows: CatalogRow[], dropped: number, byChars: boolean): string {
  const lines = [
    '## Available skills',
    'Catalog (full text via load_skill):',
    ...rows.map((r) => r.line),
  ];
  if (dropped > 0) {
    lines.push(`+${dropped} more (raise the ${byChars ? 'size' : 'entry'} limit or trim skills)`);
  }
  return lines.join('\n');
}
export interface SkillsCatalog {
  text: string;
  entries: SkillCatalogEntry[];
}
export function formatSkillsCatalog(skills: SkillSummary[]): SkillsCatalog {
  const visible = skills.filter((skill) => skill.disableModelInvocation !== true);
  if (visible.length === 0) {
    return { text: '', entries: [] };
  }
  let kept = Math.min(visible.length, MAX_ENTRIES);
  let byChars = false;
  let rows = catalogRows(visible, kept);
  let text = renderSkillsCatalog(rows, visible.length - kept, byChars);
  while (kept > 1 && text.length > MAX_CHARS) {
    kept -= 1;
    byChars = true;
    rows = catalogRows(visible, kept);
    text = renderSkillsCatalog(rows, visible.length - kept, byChars);
  }
  const lone = rows[0];
  if (lone !== undefined && text.length > MAX_CHARS) {
    const clipped: CatalogRow = {
      name: lone.name,
      line: clipCatalogLine(lone.line, MAX_CHARS - (text.length - lone.line.length)),
    };
    rows = [clipped];
    byChars = true;
    text = renderSkillsCatalog(rows, skills.length - kept, byChars);
  }
  return {
    text,
    entries: rows.map((r) => ({ name: r.name, chars: r.line.length + 1 })),
  };
}
