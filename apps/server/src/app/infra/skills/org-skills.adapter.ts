import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type {
  AgentBundleSkill,
  CreateOrgSkillBody,
  OrgSkill,
  SkillSidecar,
} from '@harnesys/contracts';
import {
  AGENT_BUNDLE_MAX_SKILL_FILE_BYTES,
  AGENT_BUNDLE_MAX_SKILL_FILES,
  SkillSidecarSchema,
} from '@harnesys/contracts';
import { lintSkill, parseSkillFile } from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  type OrgSkillFile,
  type OrgSkillFiles,
  OrgSkillsPort,
} from '../../domain/skills/org-skills.port.ts';
import { SKILL_NAME_RE } from '../../domain/skills/skill-name.ts';
import {
  SkillConflictException,
  SkillNotFoundException,
  SkillValidationException,
} from '../../domain/skills/skills.error.ts';

const SIDECAR_FILE = '.harnesys-skill.json';
const DIR_MODE = 0o700;

function hasFsCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

@Injectable()
export class OrgSkillsAdapter extends OrgSkillsPort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  list(orgId: string): OrgSkill[] {
    const root = this.layout.skillsDir(orgId);
    if (!existsSync(root)) {
      return [];
    }
    const skills: OrgSkill[] = [];
    for (const name of readdirSync(root, { withFileTypes: true })) {
      if (!name.isDirectory()) {
        continue;
      }
      const skillPath = join(root, name.name, 'SKILL.md');
      if (!existsSync(skillPath)) {
        continue;
      }
      try {
        const doc = parseSkillFile(readFileSync(skillPath, 'utf8'), skillPath);
        const sidecar = this.readSidecar(orgId, doc.name);
        const lint = lintSkill(doc);
        skills.push({
          name: doc.name,
          description: doc.description,
          ...(doc.whenToUse !== undefined ? { whenToUse: doc.whenToUse } : {}),
          origin: { kind: 'org' },
          path: join(root, name.name),
          ...(sidecar !== undefined ? { installedFrom: sidecar.url } : {}),
          canDelete: true,
          canUpdate: sidecar !== undefined,
          loadable: true,
          ...(lint.warnings.length > 0 ? { lintWarnings: lint.warnings } : {}),
        });
      } catch {}
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name));
  }

  create(orgId: string, body: CreateOrgSkillBody): OrgSkill {
    if (body.description.trim().length === 0) {
      throw new SkillValidationException('description is required');
    }
    if (body.instructions.trim().length === 0) {
      throw new SkillValidationException('instructions is required');
    }
    if (body.whenToUse === undefined || body.whenToUse.trim().length === 0) {
      throw new SkillValidationException('whenToUse is required');
    }
    const lint = lintSkill({ ...body, whenToUse: body.whenToUse });
    if (lint.errors.length > 0) {
      throw new SkillValidationException(`skill lint failed: ${lint.errors.join('; ')}`);
    }
    const root = this.layout.ensureSkillsDir(orgId);
    const skillDir = join(root, body.name);
    try {
      mkdirSync(skillDir, { mode: DIR_MODE });
    } catch (error) {
      if (hasFsCode(error, 'EEXIST')) {
        throw new SkillConflictException(`skill ${body.name} already exists`);
      }
      throw error;
    }
    writeFileSync(join(skillDir, 'SKILL.md'), formatSkillMarkdown(body), 'utf8');
    return {
      name: body.name,
      description: body.description.trim(),
      whenToUse: body.whenToUse.trim(),
      origin: { kind: 'org' },
      canDelete: true,
      canUpdate: false,
      loadable: true,
      ...(lint.warnings.length > 0 ? { lintWarnings: lint.warnings } : {}),
    };
  }

  remove(orgId: string, name: string): void {
    if (!SKILL_NAME_RE.test(name)) {
      throw new SkillValidationException(`invalid skill name: ${name}`);
    }
    const dir = join(this.layout.skillsDir(orgId), name);
    if (!existsSync(dir)) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    rmSync(dir, { recursive: true, force: true });
  }

  readSidecar(orgId: string, name: string): SkillSidecar | undefined {
    if (!SKILL_NAME_RE.test(name)) {
      return undefined;
    }
    const file = join(this.layout.skillsDir(orgId), name, SIDECAR_FILE);
    if (!existsSync(file)) {
      return undefined;
    }
    try {
      return SkillSidecarSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return undefined;
    }
  }

  writeSkillDirAtomic(orgId: string, name: string, sourceDir: string, sidecar: SkillSidecar): void {
    if (!SKILL_NAME_RE.test(name)) {
      throw new SkillValidationException(`invalid skill name: ${name}`);
    }
    const root = this.layout.ensureSkillsDir(orgId);
    const dest = join(root, name);
    try {
      mkdirSync(dest, { mode: DIR_MODE });
    } catch (error) {
      if (hasFsCode(error, 'EEXIST')) {
        throw new SkillConflictException(`skill ${name} already exists`);
      }
      throw error;
    }
    try {
      cpSync(sourceDir, dest, { recursive: true });
    } catch (error) {
      rmSync(dest, { recursive: true, force: true });
      throw error;
    }
    writeFileSync(join(dest, SIDECAR_FILE), JSON.stringify(sidecar, null, 2), 'utf8');
  }

  exportSkill(orgId: string, name: string): OrgSkillFiles | null {
    if (!SKILL_NAME_RE.test(name)) {
      return null;
    }
    const dir = join(this.layout.skillsDir(orgId), name);
    if (!existsSync(join(dir, 'SKILL.md'))) {
      return null;
    }
    const files = collectSkillFiles(dir, name);
    if (files.length === 0) {
      return null;
    }
    const sidecar = this.readSidecar(orgId, name);
    return {
      files,
      ...(sidecar !== undefined ? { sidecar } : {}),
    };
  }

  writeSkillFiles(orgId: string, skill: AgentBundleSkill): OrgSkill {
    if (!SKILL_NAME_RE.test(skill.name)) {
      throw new SkillValidationException(`invalid skill name: ${skill.name}`);
    }
    for (const file of skill.files) {
      if (!isSafeRelativePath(file.path)) {
        throw new SkillValidationException(`invalid skill file path: ${file.path}`);
      }
    }
    const root = this.layout.ensureSkillsDir(orgId);
    const dest = join(root, skill.name);
    try {
      mkdirSync(dest, { mode: DIR_MODE });
    } catch (error) {
      if (hasFsCode(error, 'EEXIST')) {
        throw new SkillConflictException(`skill ${skill.name} already exists`);
      }
      throw error;
    }
    try {
      for (const file of skill.files) {
        const target = join(dest, ...file.path.split('/'));
        mkdirSync(dirname(target), { recursive: true, mode: DIR_MODE });
        writeFileSync(target, file.content, 'utf8');
      }
      if (skill.sidecar !== undefined) {
        writeFileSync(join(dest, SIDECAR_FILE), JSON.stringify(skill.sidecar, null, 2), 'utf8');
      }
    } catch (error) {
      rmSync(dest, { recursive: true, force: true });
      throw error;
    }
    const created = this.list(orgId).find((entry) => entry.name === skill.name);
    if (created === undefined) {
      rmSync(dest, { recursive: true, force: true });
      throw new SkillValidationException(`skill ${skill.name} could not be loaded after import`);
    }
    return created;
  }
}

function collectSkillFiles(root: string, name: string): OrgSkillFile[] {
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

function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\') || path.includes('\0')) {
    return false;
  }
  return path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

function formatSkillMarkdown(input: CreateOrgSkillBody): string {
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
