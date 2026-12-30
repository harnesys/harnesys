import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type {
  CreateOrgSkillBody,
  OrgSkill,
  OrgSkillVersion,
  OrgSkillVersionSummary,
  SkillFileContent,
  SkillSidecar,
} from '@harnesys/contracts';
import {
  AGENT_BUNDLE_MAX_SKILL_FILE_BYTES,
  AGENT_BUNDLE_MAX_SKILL_FILES,
} from '@harnesys/contracts';
import { lintSkill, parseSkillFile } from 'harnesys';
import type { OrgSkillFile } from '../../domain/skills/org-skills.port.ts';
import { SkillValidationException } from '../../domain/skills/skills.error.ts';

export const SIDECAR_FILE = '.harnesys-skill.json';

export interface CurrentSkillContent {
  name: string;
  description: string;
  whenToUse?: string;
  instructions: string;
  files: SkillFileContent[];
}

export function hasFsCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

export function sameSnapshot(snapshot: OrgSkillVersion, current: CurrentSkillContent): boolean {
  return (
    snapshot.description === current.description &&
    (snapshot.whenToUse ?? '') === (current.whenToUse ?? '') &&
    snapshot.instructions === current.instructions &&
    JSON.stringify(snapshot.files) === JSON.stringify(sortFiles(current.files))
  );
}

export function sortFiles(files: SkillFileContent[]): SkillFileContent[] {
  return [...files].sort((a, b) => a.path.localeCompare(b.path));
}

export function validateFiles(files: SkillFileContent[]): SkillFileContent[] {
  const seen = new Set<string>();
  for (const file of files) {
    if (!isSafeRelativePath(file.path) || isHiddenPath(file.path) || file.path === 'SKILL.md') {
      throw new SkillValidationException(`invalid skill file path: ${file.path}`);
    }
    if (seen.has(file.path)) {
      throw new SkillValidationException(`duplicate skill file path: ${file.path}`);
    }
    seen.add(file.path);
  }
  return sortFiles(files);
}

export function isHiddenPath(path: string): boolean {
  return path.split('/').some((part) => part.startsWith('.'));
}

export function versionSummary(version: OrgSkillVersion): OrgSkillVersionSummary {
  return {
    version: version.version,
    createdAt: version.createdAt,
    author: version.author,
    source: version.source,
    description: version.description,
    ...(version.whenToUse !== undefined ? { whenToUse: version.whenToUse } : {}),
    ...(version.note !== undefined ? { note: version.note } : {}),
    instructionsChars: version.instructionsChars,
    fileCount: version.fileCount,
  };
}

export function collectSupportingFiles(root: string): SkillFileContent[] {
  const files = collectSkillFiles(root, '');
  return sortFiles(
    files.filter(
      (file) => file.path !== 'SKILL.md' && file.path !== SIDECAR_FILE && !isHiddenPath(file.path),
    ),
  );
}

export function collectSkillFiles(root: string, name: string): OrgSkillFile[] {
  const files: OrgSkillFile[] = [];
  const state = { totalBytes: 0 };
  walkSkillFiles(root, '', name, files, state);
  return files;
}

function walkSkillFiles(
  absDir: string,
  relDir: string,
  name: string,
  files: OrgSkillFile[],
  state: { totalBytes: number },
): void {
  const entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
    if (entry.isSymbolicLink() || rel === SIDECAR_FILE) {
      continue;
    }
    if (entry.isDirectory()) {
      walkSkillFiles(join(absDir, entry.name), rel, name, files, state);
      continue;
    }
    if (entry.isFile()) {
      addSkillFile(join(absDir, entry.name), rel, name, files, state);
    }
  }
}

function addSkillFile(
  absPath: string,
  rel: string,
  name: string,
  files: OrgSkillFile[],
  state: { totalBytes: number },
): void {
  const content = readFileSync(absPath, 'utf8');
  state.totalBytes += Buffer.byteLength(content);
  if (files.length >= AGENT_BUNDLE_MAX_SKILL_FILES) {
    throw new SkillValidationException(`skill ${name} has too many files to export`);
  }
  if (state.totalBytes > AGENT_BUNDLE_MAX_SKILL_FILE_BYTES) {
    throw new SkillValidationException(`skill ${name} is too large to export`);
  }
  files.push({ path: rel, content });
}

export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\') || path.includes('\0')) {
    return false;
  }
  return path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

export function lintSkillFields(input: CreateOrgSkillBody) {
  return lintSkill({
    name: input.name,
    description: input.description,
    whenToUse: input.whenToUse,
    instructions: input.instructions,
  });
}

export function formatSkillMarkdown(input: CreateOrgSkillBody): string {
  const lines = [
    '---',
    `name: ${yamlString(input.name)}`,
    `description: ${yamlString(input.description.trim())}`,
  ];
  if (input.whenToUse !== undefined && input.whenToUse.length > 0) {
    lines.push(`when_to_use: ${yamlString(input.whenToUse)}`);
  }
  lines.push('---', '', input.instructions.trim(), '');
  return lines.join('\n');
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

export function readCurrentSkill(name: string, root: string): CurrentSkillContent | null {
  const skillPath = join(root, name, 'SKILL.md');
  if (!existsSync(skillPath)) {
    return null;
  }
  try {
    const doc = parseSkillFile(readFileSync(skillPath, 'utf8'), skillPath);
    return {
      name: doc.name,
      description: doc.description,
      ...(doc.whenToUse !== undefined ? { whenToUse: doc.whenToUse } : {}),
      instructions: doc.instructions,
      files: collectSupportingFiles(join(root, name)),
    };
  } catch {
    return null;
  }
}

export function syncSupportingFiles(skillDir: string, nextFiles: SkillFileContent[]): void {
  const existing = collectSupportingFiles(skillDir);
  const nextPaths = new Set(nextFiles.map((file) => file.path));
  for (const file of existing) {
    if (!nextPaths.has(file.path)) {
      rmSync(join(skillDir, ...file.path.split('/')), { force: true });
    }
  }
  for (const file of nextFiles) {
    const target = join(skillDir, ...file.path.split('/'));
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    writeFileSync(target, file.content, 'utf8');
  }
}

export function readOrgSkillEntry(
  name: string,
  root: string,
  sidecar: SkillSidecar | undefined,
): OrgSkill | null {
  const skillPath = join(root, name, 'SKILL.md');
  if (!existsSync(skillPath)) {
    return null;
  }
  try {
    const doc = parseSkillFile(readFileSync(skillPath, 'utf8'), skillPath);
    const lint = lintSkill(doc);
    return {
      name: doc.name,
      description: doc.description,
      ...(doc.whenToUse !== undefined ? { whenToUse: doc.whenToUse } : {}),
      origin: { kind: 'org' },
      path: join(root, name),
      ...(sidecar !== undefined ? { installedFrom: sidecar.url } : {}),
      canDelete: true,
      canUpdate: sidecar !== undefined,
      loadable: true,
      ...(lint.warnings.length > 0 ? { lintWarnings: lint.warnings } : {}),
    };
  } catch {
    return null;
  }
}
