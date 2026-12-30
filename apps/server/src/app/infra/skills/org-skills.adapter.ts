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
  OrgSkillVersion,
  OrgSkillVersionSummary,
  SkillSidecar,
} from '@harnesys/contracts';
import { SkillSidecarSchema } from '@harnesys/contracts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  type OrgSkillChangeMeta,
  type OrgSkillContent,
  type OrgSkillFiles,
  OrgSkillsPort,
  type OrgSkillUpdateInput,
} from '../../domain/skills/org-skills.port.ts';
import { SKILL_NAME_RE } from '../../domain/skills/skill-name.ts';
import {
  SkillConflictException,
  SkillNotFoundException,
  SkillValidationException,
} from '../../domain/skills/skills.error.ts';
import { OrgSkillHistoryStore } from './org-skill-history.store.ts';
import {
  type CurrentSkillContent,
  collectSkillFiles,
  formatSkillMarkdown,
  hasFsCode,
  isSafeRelativePath,
  lintSkillFields,
  readCurrentSkill,
  readOrgSkillEntry,
  SIDECAR_FILE,
  sortFiles,
  syncSupportingFiles,
  validateFiles,
  versionSummary,
} from './org-skills.fs.ts';

const DIR_MODE = 0o700;

@Injectable()
export class OrgSkillsAdapter extends OrgSkillsPort {
  private readonly history: OrgSkillHistoryStore;

  constructor(private readonly layout: HostFsLayoutPort) {
    super();
    this.history = new OrgSkillHistoryStore(layout);
  }

  list(orgId: string): OrgSkill[] {
    const root = this.layout.skillsDir(orgId);
    if (!existsSync(root)) {
      return [];
    }
    const skills: OrgSkill[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) {
        continue;
      }
      const skill = readOrgSkillEntry(entry.name, root, this.readSidecar(orgId, entry.name));
      if (skill !== null) {
        skills.push(skill);
      }
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name));
  }

  create(orgId: string, body: CreateOrgSkillBody, meta?: { actor?: string }): OrgSkill {
    if (body.description.trim().length === 0) {
      throw new SkillValidationException('description is required');
    }
    if (body.instructions.trim().length === 0) {
      throw new SkillValidationException('instructions is required');
    }
    if (body.whenToUse === undefined || body.whenToUse.trim().length === 0) {
      throw new SkillValidationException('whenToUse is required');
    }
    const lint = lintSkillFields(body);
    if (lint.errors.length > 0) {
      throw new SkillValidationException(`skill lint failed: ${lint.errors.join('; ')}`);
    }
    const files = body.files === undefined ? [] : validateFiles(body.files);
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
    if (files.length > 0) {
      syncSupportingFiles(skillDir, files);
    }
    const current = readCurrentSkill(body.name, root);
    if (current !== null) {
      this.history.appendSnapshot(orgId, body.name, current, {
        actor: meta?.actor ?? 'owner',
        source: 'create',
      });
    }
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

  detail(orgId: string, name: string): OrgSkillContent | null {
    this.assertSkillName(name);
    const root = this.layout.skillsDir(orgId);
    const current = readCurrentSkill(name, root);
    if (current === null) {
      return null;
    }
    this.history.ensureHistory(orgId, name, current);
    const version = this.history.readVersions(orgId, name).at(-1)?.version ?? 1;
    const skill = readOrgSkillEntry(name, root, this.readSidecar(orgId, name));
    if (skill === null) {
      return null;
    }
    return { skill, instructions: current.instructions, files: current.files, version };
  }

  update(
    orgId: string,
    name: string,
    body: OrgSkillUpdateInput,
    meta: OrgSkillChangeMeta,
  ): { skill: OrgSkill; version: number } {
    this.assertSkillName(name);
    const root = this.layout.ensureSkillsDir(orgId);
    const current = readCurrentSkill(name, root);
    if (current === null) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    const nextDescription = (body.description ?? current.description).trim();
    const nextWhenToUse = (body.whenToUse ?? current.whenToUse ?? '').trim();
    const nextInstructions = (body.instructions ?? current.instructions).trim();
    if (nextDescription.length === 0) {
      throw new SkillValidationException('description is required');
    }
    if (nextInstructions.length === 0) {
      throw new SkillValidationException('instructions is required');
    }
    const nextFiles = body.files === undefined ? current.files : validateFiles(body.files);
    const nextBody: CreateOrgSkillBody = {
      name,
      description: nextDescription,
      whenToUse: nextWhenToUse,
      instructions: nextInstructions,
    };
    const lint = lintSkillFields(nextBody);
    if (lint.errors.length > 0) {
      throw new SkillValidationException(`skill lint failed: ${lint.errors.join('; ')}`);
    }
    this.history.ensureHistory(orgId, name, current);
    const skillDir = join(root, name);
    writeFileSync(join(skillDir, 'SKILL.md'), formatSkillMarkdown(nextBody), 'utf8');
    if (body.files !== undefined) {
      syncSupportingFiles(skillDir, nextFiles);
    }
    const updated: CurrentSkillContent = {
      name,
      description: nextDescription,
      ...(nextWhenToUse.length > 0 ? { whenToUse: nextWhenToUse } : {}),
      instructions: nextInstructions,
      files: sortFiles(nextFiles),
    };
    const snapshot = this.history.appendSnapshot(orgId, name, updated, meta);
    const skill = readOrgSkillEntry(name, root, this.readSidecar(orgId, name)) ?? {
      name,
      description: nextDescription,
      ...(nextWhenToUse.length > 0 ? { whenToUse: nextWhenToUse } : {}),
      origin: { kind: 'org' } as const,
      canDelete: true,
      canUpdate: this.readSidecar(orgId, name) !== undefined,
      loadable: true,
      ...(lint.warnings.length > 0 ? { lintWarnings: lint.warnings } : {}),
    };
    return { skill, version: snapshot.version };
  }

  listVersions(orgId: string, name: string): OrgSkillVersionSummary[] {
    this.assertSkillName(name);
    const current = readCurrentSkill(name, this.layout.skillsDir(orgId));
    if (current !== null) {
      this.history.ensureHistory(orgId, name, current);
    }
    return this.history.readVersions(orgId, name).map(versionSummary);
  }

  readVersion(orgId: string, name: string, version: number): OrgSkillVersion | undefined {
    this.assertSkillName(name);
    if (!Number.isInteger(version) || version < 1) {
      return undefined;
    }
    if (version === 1 && this.history.readVersion(orgId, name, 1) === undefined) {
      const current = readCurrentSkill(name, this.layout.skillsDir(orgId));
      if (current !== null) {
        this.history.ensureHistory(orgId, name, current);
      }
    }
    return this.history.readVersion(orgId, name, version);
  }

  remove(orgId: string, name: string): void {
    this.assertSkillName(name);
    const dir = join(this.layout.skillsDir(orgId), name);
    if (!existsSync(dir)) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    rmSync(dir, { recursive: true, force: true });
    this.history.clear(orgId, name);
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
    return { files, ...(sidecar !== undefined ? { sidecar } : {}) };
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
    mkdirSkillDir(dest);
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
    const current = readCurrentSkill(skill.name, root);
    if (current !== null) {
      this.history.appendSnapshot(orgId, skill.name, current, {
        actor: 'system',
        source: 'baseline',
      });
    }
    return created;
  }

  private assertSkillName(name: string): void {
    if (!SKILL_NAME_RE.test(name)) {
      throw new SkillValidationException(`invalid skill name: ${name}`);
    }
  }
}

function mkdirSkillDir(dest: string): void {
  try {
    mkdirSync(dest, { mode: DIR_MODE });
  } catch (error) {
    if (hasFsCode(error, 'EEXIST')) {
      throw new SkillConflictException(`skill ${dest.split('/').pop() ?? dest} already exists`);
    }
    throw error;
  }
}
