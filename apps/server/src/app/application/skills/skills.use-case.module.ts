import { Module } from '@harnesys/brix';
import { NotificationsUseCaseModule } from '../notifications/notifications-use-case.module.ts';
import { ApproveSkillProposalUseCase } from './approve-skill-proposal.use-case.ts';
import { CreateOrgSkillUseCase } from './create-org-skill.use-case.ts';
import { CreateSkillProposalUseCase } from './create-skill-proposal.use-case.ts';
import { DeleteOrgSkillUseCase } from './delete-org-skill.use-case.ts';
import { DiffOrgSkillVersionsUseCase } from './diff-org-skill-versions.use-case.ts';
import { DiscoverRepoSkillsUseCase } from './discover-repo-skills.use-case.ts';
import { GetEffectiveSkillsUseCase } from './get-effective-skills.use-case.ts';
import { GetOrgSkillUseCase } from './get-org-skill.use-case.ts';
import { GetOrgSkillVersionUseCase } from './get-org-skill-version.use-case.ts';
import { GetSkillProposalUseCase } from './get-skill-proposal.use-case.ts';
import { InstallBundledSkillUseCase } from './install-bundled-skill.use-case.ts';
import { InstallRepoSkillsUseCase } from './install-repo-skills.use-case.ts';
import { ListOrgSkillVersionsUseCase } from './list-org-skill-versions.use-case.ts';
import { ListOrgSkillsUseCase } from './list-org-skills.use-case.ts';
import { ListSkillProposalsUseCase } from './list-skill-proposals.use-case.ts';
import { RejectSkillProposalUseCase } from './reject-skill-proposal.use-case.ts';
import { ReloadOrgSkillsUseCase } from './reload-org-skills.use-case.ts';
import { RestoreSystemSkillUseCase } from './restore-system-skill.use-case.ts';
import { RollbackOrgSkillUseCase } from './rollback-org-skill.use-case.ts';
import { SearchSkillsUseCase } from './search-skills.use-case.ts';
import { SkillsToolsProvider } from './skills-tools.provider.ts';
import { UpdateInstalledSkillUseCase } from './update-installed-skill.use-case.ts';
import { UpdateOrgSkillUseCase } from './update-org-skill.use-case.ts';

const useCases = [
  ListOrgSkillsUseCase,
  GetEffectiveSkillsUseCase,
  CreateOrgSkillUseCase,
  CreateSkillProposalUseCase,
  ListSkillProposalsUseCase,
  GetSkillProposalUseCase,
  ApproveSkillProposalUseCase,
  RejectSkillProposalUseCase,
  GetOrgSkillUseCase,
  UpdateOrgSkillUseCase,
  ListOrgSkillVersionsUseCase,
  GetOrgSkillVersionUseCase,
  RollbackOrgSkillUseCase,
  DiffOrgSkillVersionsUseCase,
  ReloadOrgSkillsUseCase,
  RestoreSystemSkillUseCase,
  DeleteOrgSkillUseCase,
  SearchSkillsUseCase,
  DiscoverRepoSkillsUseCase,
  InstallBundledSkillUseCase,
  InstallRepoSkillsUseCase,
  UpdateInstalledSkillUseCase,
];

@Module({
  imports: [NotificationsUseCaseModule],
  providers: [...useCases, SkillsToolsProvider],
  exports: [...useCases],
})
export class SkillsUseCaseModule {}
