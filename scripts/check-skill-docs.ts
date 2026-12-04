import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as runtime from '../packages/harnesys/index.ts';
import { lspCapability } from '../packages/harnesys/src/packs/lsp/index.ts';
import { skillsCapability } from '../packages/harnesys/src/packs/skills/index.ts';
import { orgPackNames } from '../apps/server/src/app/domain/runtime/org-pack-list.ts';

const ROOT = join(import.meta.dir, '..');
const PACKS_MD = join(ROOT, 'apps/server/assets/skills/harnesys-system/references/packs.md');
const SKILLS_MD = join(ROOT, 'apps/server/assets/skills/harnesys-system/references/skills.md');
const SYSTEM_SKILL = join(ROOT, 'apps/server/assets/skills/harnesys-system/SKILL.md');
const SKILLS_DIR = join(ROOT, 'apps/server/assets/skills');

interface PackCapability {
  meta: { tools: Array<{ name: string }> };
}

const CAPABILITIES: Record<string, PackCapability> = {
  core: runtime.coreCapability,
  files: runtime.filesCapability,
  shell: runtime.shellCapability,
  image: runtime.imageCapability,
  decision: runtime.decisionCapability,
  web: runtime.webCapability,
  lsp: lspCapability,
  agents: runtime.agentsCapability,
  automations: runtime.automationsCapability,
  mcp: runtime.mcpCapability,
  plan: runtime.planCapability,
  threads: runtime.threadsCapability,
  issues: runtime.issuesCapability,
  directory: runtime.directoryCapability,
  'org-admin': runtime.orgAdminCapability,
  signals: runtime.signalsCapability,
  manager: runtime.managerCapability,
  dashboards: runtime.dashboardsCapability,
  'pin-memory': runtime.pinMemoryCapability,
  'semantic-memory': runtime.semanticMemoryCapability,
  'knowledge-memory': runtime.knowledgeMemoryCapability,
  skills: skillsCapability,
  sources: runtime.sourcesCapability,
};

const NUMBER_WORDS = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
];

const errors: string[] = [];
const packsMd = readFileSync(PACKS_MD, 'utf8');
const skillsMd = readFileSync(SKILLS_MD, 'utf8');
const systemSkill = readFileSync(SYSTEM_SKILL, 'utf8');

function check(condition: boolean, message: string): void {
  if (!condition) {
    errors.push(message);
  }
}

function sectionOf(text: string, heading: string, next = '### '): string {
  const start = text.indexOf(heading);
  if (start === -1) {
    return '';
  }
  const end = text.indexOf(next, start + heading.length);
  return end === -1 ? text.slice(start) : text.slice(start, end);
}

function tableTools(section: string): string[] {
  return [...section.matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((match) => match[1] ?? '');
}

function sorted(values: string[]): string[] {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function compare(label: string, documented: string[], actual: string[]): void {
  const docs = sorted(documented);
  const real = sorted(actual);
  const missing = real.filter((name) => !docs.includes(name));
  const extra = docs.filter((name) => !real.includes(name));
  check(missing.length === 0, `${label}: missing from docs: ${missing.join(', ')}`);
  check(extra.length === 0, `${label}: documented but not in code: ${extra.join(', ')}`);
}

const packNames = orgPackNames();
const packHeadings = [...packsMd.matchAll(/^### ([a-z][a-z0-9-]*) — /gm)].map(
  (match) => match[1] ?? '',
);
compare('packs.md pack headings', packHeadings, packNames);

const countMatch = packsMd.match(/There are \*\*(\d+) host packs\*\*/);
check(countMatch?.[1] === String(packNames.length), `packs.md count must be ${packNames.length}`);
check(
  systemSkill.includes(`the ${packNames.length} capability packs`),
  `harnesys-system description must say ${packNames.length} capability packs`,
);
check(
  systemSkill.includes(`every capability pack (${packNames.length})`),
  `harnesys-system packs.md row must say (${packNames.length})`,
);

for (const name of packNames) {
  const heading = `### ${name} — `;
  const capability = CAPABILITIES[name];
  check(capability !== undefined, `no capability export wired for pack "${name}"`);
  if (capability === undefined) {
    continue;
  }
  const actual = capability.meta.tools.map((tool) => tool.name);
  compare(`packs.md ${name} tools`, tableTools(sectionOf(packsMd, heading)), actual);
}

const skillDirs = sorted(
  readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name),
);
const bundledSection = sectionOf(skillsMd, '## Bundled skills', '## ');
const documentedSkills = [...bundledSection.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map(
  (match) => match[1] ?? '',
);
compare('skills.md bundled skills', documentedSkills, skillDirs);
const expectedWord = NUMBER_WORDS[skillDirs.length] ?? String(skillDirs.length);
check(
  bundledSection.includes(`${expectedWord} ship in`),
  `skills.md must open the bundled section with "${expectedWord} ship in"`,
);

if (errors.length > 0) {
  for (const error of errors) {
    process.stdout.write(`docs: ${error}\n`);
  }
  process.exit(1);
}
process.stdout.write('docs: pack inventory and bundled skills are in sync\n');
