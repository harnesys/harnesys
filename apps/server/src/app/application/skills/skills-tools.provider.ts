import { Injectable } from '@harnesys/brix';
import { PersonalSkillsPort } from '../../domain/skills/personal-skills.port.ts';
import type { OrgSkillsDeps } from '../../infra/runtime/packs/org-skills.pack.port.ts';
import { setSkillsToolsDeps } from '../../infra/runtime/packs/skills-tools.holder.ts';
import { CreateOrgSkillUseCase } from './create-org-skill.use-case.ts';
import { CreateSkillProposalUseCase } from './create-skill-proposal.use-case.ts';
import { DeleteOrgSkillUseCase } from './delete-org-skill.use-case.ts';
import { DiscoverRepoSkillsUseCase } from './discover-repo-skills.use-case.ts';
import { GetOrgSkillUseCase } from './get-org-skill.use-case.ts';
import { InstallRepoSkillsUseCase } from './install-repo-skills.use-case.ts';
import { ListOrgSkillVersionsUseCase } from './list-org-skill-versions.use-case.ts';
import { ListOrgSkillsUseCase } from './list-org-skills.use-case.ts';
import { ListSkillProposalsUseCase } from './list-skill-proposals.use-case.ts';
import { SearchSkillsUseCase } from './search-skills.use-case.ts';
import { UpdateOrgSkillUseCase } from './update-org-skill.use-case.ts';

@Injectable()
export class SkillsToolsProvider {
  constructor(
    private readonly createSkill: CreateOrgSkillUseCase,
    private readonly list: ListOrgSkillsUseCase,
    private readonly remove: DeleteOrgSkillUseCase,
    private readonly discover: DiscoverRepoSkillsUseCase,
    private readonly install: InstallRepoSkillsUseCase,
    private readonly search: SearchSkillsUseCase,
    private readonly getSkill: GetOrgSkillUseCase,
    private readonly updateSkill: UpdateOrgSkillUseCase,
    private readonly proposeSkillUpdate: CreateSkillProposalUseCase,
    private readonly listVersions: ListOrgSkillVersionsUseCase,
    private readonly listProposals: ListSkillProposalsUseCase,
    private readonly personalSkills: PersonalSkillsPort,
  ) {
    const deps: OrgSkillsDeps = {
      personalSkills: this.personalSkills,
      createSkill: this.createSkill,
      list: this.list,
      getSkill: this.getSkill,
      listVersions: this.listVersions,
      listProposals: this.listProposals,
      updateSkill: this.updateSkill,
      proposeSkillUpdate: this.proposeSkillUpdate,
      remove: this.remove,
      discover: this.discover,
      install: this.install,
      search: this.search,
    };
    setSkillsToolsDeps(deps);
  }
}
