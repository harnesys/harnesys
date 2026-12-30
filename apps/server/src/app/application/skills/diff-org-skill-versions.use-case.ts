import { Injectable } from '@harnesys/brix';
import type { OrgSkillDiffEntry, OrgSkillDiffResponse } from '@harnesys/contracts';
import { OrgSkillsPort } from '../../domain/skills/org-skills.port.ts';
import { SkillNotFoundException } from '../../domain/skills/skills.error.ts';

export interface DiffOrgSkillVersionsRequest {
  orgId: string;
  name: string;
  from: number;
  to: number;
}

@Injectable()
export class DiffOrgSkillVersionsUseCase {
  constructor(private readonly skills: OrgSkillsPort) {}

  async execute(request: DiffOrgSkillVersionsRequest): Promise<OrgSkillDiffResponse> {
    const before = this.skills.readVersion(request.orgId, request.name, request.from);
    if (before === undefined) {
      throw new SkillNotFoundException(`skill ${request.name} version ${request.from} not found`);
    }
    const after = this.skills.readVersion(request.orgId, request.name, request.to);
    if (after === undefined) {
      throw new SkillNotFoundException(`skill ${request.name} version ${request.to} not found`);
    }
    return {
      from: before.version,
      to: after.version,
      entries: diffEntries(before, after),
    };
  }
}

function diffEntries(
  before: {
    description: string;
    whenToUse?: string;
    instructions: string;
    files: { path: string; content: string }[];
  },
  after: {
    description: string;
    whenToUse?: string;
    instructions: string;
    files: { path: string; content: string }[];
  },
): OrgSkillDiffEntry[] {
  const entries: OrgSkillDiffEntry[] = [];
  if (before.description !== after.description) {
    entries.push({ path: 'description', before: before.description, after: after.description });
  }
  if ((before.whenToUse ?? '') !== (after.whenToUse ?? '')) {
    entries.push({
      path: 'when_to_use',
      before: before.whenToUse ?? null,
      after: after.whenToUse ?? null,
    });
  }
  if (before.instructions !== after.instructions) {
    entries.push({ path: 'SKILL.md', before: before.instructions, after: after.instructions });
  }
  const beforeFiles = new Map(before.files.map((file) => [file.path, file.content]));
  const afterFiles = new Map(after.files.map((file) => [file.path, file.content]));
  const paths = [...new Set([...beforeFiles.keys(), ...afterFiles.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );
  for (const path of paths) {
    const left = beforeFiles.get(path);
    const right = afterFiles.get(path);
    if (left !== right) {
      entries.push({ path, before: left ?? null, after: right ?? null });
    }
  }
  return entries;
}
