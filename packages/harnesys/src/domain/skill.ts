export type SkillOriginTag = 'system' | 'personal' | 'host' | 'org' | 'plugin' | 'source';
export interface SkillSummary {
  name: string;
  description: string;
  whenToUse?: string;
  disableModelInvocation?: boolean;
  origin?: SkillOriginTag;
}
export type SkillDocument = SkillSummary & {
  instructions: string;
  files?: string[];
};
export interface SkillFile {
  path: string;
  content: string;
}
