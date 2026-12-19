import type {
  AgentBundleSkill,
  CreateOrgSkillBody,
  OrgSkill,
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

export abstract class OrgSkillsPort {
  abstract list(orgId: string): OrgSkill[];
  abstract create(orgId: string, body: CreateOrgSkillBody): OrgSkill;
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
