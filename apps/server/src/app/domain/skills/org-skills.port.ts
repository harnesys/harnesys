import type {
  AgentBundleSkill,
  CreateOrgSkillBody,
  OrgSkill,
  OrgSkillVersion,
  OrgSkillVersionSource,
  OrgSkillVersionSummary,
  SkillFileContent,
  SkillSidecar,
} from '@harnesys/contracts';

export interface OrgSkillFile {
  path: string;
  content: string;
}

export interface OrgSkillFiles {
  files: OrgSkillFile[];
  sidecar?: SkillSidecar;
}

export interface OrgSkillContent {
  skill: OrgSkill;
  instructions: string;
  files: SkillFileContent[];
  version: number;
}

export interface OrgSkillUpdateInput {
  description?: string;
  whenToUse?: string;
  instructions?: string;
  files?: SkillFileContent[];
  note?: string;
}

export interface OrgSkillChangeMeta {
  actor: string;
  source: OrgSkillVersionSource;
  note?: string;
}

export abstract class OrgSkillsPort {
  abstract list(orgId: string): OrgSkill[];
  abstract create(orgId: string, body: CreateOrgSkillBody, meta?: { actor?: string }): OrgSkill;
  abstract detail(orgId: string, name: string): OrgSkillContent | null;
  abstract update(
    orgId: string,
    name: string,
    body: OrgSkillUpdateInput,
    meta: OrgSkillChangeMeta,
  ): { skill: OrgSkill; version: number };
  abstract listVersions(orgId: string, name: string): OrgSkillVersionSummary[];
  abstract readVersion(orgId: string, name: string, version: number): OrgSkillVersion | undefined;
  abstract remove(orgId: string, name: string): void;
  abstract readSidecar(orgId: string, name: string): SkillSidecar | undefined;
  abstract writeSkillDirAtomic(
    orgId: string,
    name: string,
    sourceDir: string,
    sidecar: SkillSidecar,
  ): void;
  abstract exportSkill(orgId: string, name: string): OrgSkillFiles | null;
  abstract writeSkillFiles(orgId: string, skill: AgentBundleSkill): OrgSkill;
}
