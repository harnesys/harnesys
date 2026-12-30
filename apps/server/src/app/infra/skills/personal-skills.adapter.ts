import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import type { CreateOrgSkillBody, OrgSkill } from '@harnesys/contracts';
import { lintSkill, parseSkillFile } from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type {
  OrgSkillChangeMeta,
  OrgSkillContent,
  OrgSkillUpdateInput,
} from '../../domain/skills/org-skills.port.ts';
import { PersonalSkillsPort } from '../../domain/skills/personal-skills.port.ts';
import { SKILL_NAME_RE } from '../../domain/skills/skill-name.ts';
import {
  SkillConflictException,
  SkillNotFoundException,
  SkillValidationException,
} from '../../domain/skills/skills.error.ts';
import {
  formatSkillMarkdown,
  hasFsCode,
  readCurrentSkill,
  syncSupportingFiles,
  validateFiles,
} from './org-skills.fs.ts';

const DIR_MODE = 0o700;

@Injectable()
export class PersonalSkillsAdapter extends PersonalSkillsPort {
  constructor(private readonly layout: HostFsLayoutPort) {
    super();
  }

  list(orgId: string, userId: string): OrgSkill[] {
    const root = this.root(orgId, userId);
    if (!existsSync(root)) {
      return [];
    }
    const skills: OrgSkill[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) {
        continue;
      }
      const skill = this.readEntry(entry.name, root);
      if (skill !== null) {
        skills.push(skill);
      }
    }
    return skills.sort((a, b) => a.name.localeCompare(b.name));
  }

  detail(orgId: string, userId: string, name: string): OrgSkillContent | null {
    this.assertName(name);
    const root = this.root(orgId, userId);
    const current = readCurrentSkill(name, root);
    if (current === null) {
      return null;
    }
    const skill = this.readEntry(name, root);
    if (skill === null) {
      return null;
    }
    return { skill, instructions: current.instructions, files: current.files, version: 1 };
  }

  create(
    orgId: string,
    userId: string,
    body: CreateOrgSkillBody,
    _meta?: { actor?: string },
  ): OrgSkill {
    const lint = this.validateBody(body);
    const files = body.files === undefined ? [] : validateFiles(body.files);
    const root = this.root(orgId, userId);
    mkdirSync(root, { recursive: true, mode: DIR_MODE });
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
    const entry = this.readEntry(body.name, root);
    if (entry === null) {
      throw new SkillValidationException(`skill ${body.name} could not be loaded after create`);
    }
    return lint.warnings.length > 0 ? { ...entry, lintWarnings: lint.warnings } : entry;
  }

  update(
    orgId: string,
    userId: string,
    name: string,
    body: OrgSkillUpdateInput,
    _meta?: OrgSkillChangeMeta,
  ): { skill: OrgSkill; version: number } {
    this.assertName(name);
    const root = this.root(orgId, userId);
    const current = readCurrentSkill(name, root);
    if (current === null) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    const next: CreateOrgSkillBody = {
      name,
      description: (body.description ?? current.description).trim(),
      whenToUse: (body.whenToUse ?? current.whenToUse ?? '').trim(),
      instructions: (body.instructions ?? current.instructions).trim(),
    };
    const lint = this.validateBody(next);
    const skillDir = join(root, name);
    writeFileSync(join(skillDir, 'SKILL.md'), formatSkillMarkdown(next), 'utf8');
    if (body.files !== undefined) {
      syncSupportingFiles(skillDir, validateFiles(body.files));
    }
    const entry = this.readEntry(name, root);
    if (entry === null) {
      throw new SkillValidationException(`skill ${name} could not be loaded after update`);
    }
    const skill = lint.warnings.length > 0 ? { ...entry, lintWarnings: lint.warnings } : entry;
    return { skill, version: 1 };
  }

  remove(orgId: string, userId: string, name: string): void {
    this.assertName(name);
    const dir = join(this.root(orgId, userId), name);
    if (!existsSync(dir)) {
      throw new SkillNotFoundException(`skill ${name} not found`);
    }
    rmSync(dir, { recursive: true, force: true });
  }

  private validateBody(body: CreateOrgSkillBody) {
    if (!SKILL_NAME_RE.test(body.name)) {
      throw new SkillValidationException(`invalid skill name: ${body.name}`);
    }
    if (body.description.trim().length === 0) {
      throw new SkillValidationException('description is required');
    }
    if (body.instructions.trim().length === 0) {
      throw new SkillValidationException('instructions is required');
    }
    if (body.whenToUse.trim().length === 0) {
      throw new SkillValidationException('whenToUse is required');
    }
    const lint = lintSkill({
      name: body.name,
      description: body.description,
      whenToUse: body.whenToUse.trim(),
      instructions: body.instructions,
    });
    if (lint.errors.length > 0) {
      throw new SkillValidationException(`skill lint failed: ${lint.errors.join('; ')}`);
    }
    return lint;
  }

  private readEntry(name: string, root: string): OrgSkill | null {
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
        origin: { kind: 'personal' },
        path: join(root, name),
        canDelete: true,
        canUpdate: false,
        loadable: true,
        ...(lint.warnings.length > 0 ? { lintWarnings: lint.warnings } : {}),
      };
    } catch {
      return null;
    }
  }

  private assertName(name: string): void {
    if (!SKILL_NAME_RE.test(name)) {
      throw new SkillValidationException(`invalid skill name: ${name}`);
    }
  }

  private root(orgId: string, userId: string): string {
    if (!/^[A-Za-z0-9._-]+$/.test(userId)) {
      throw new SkillValidationException(`invalid user id for personal skills: ${userId}`);
    }
    return join(this.layout.orgDir(orgId), 'users', userId, 'skills');
  }
}
