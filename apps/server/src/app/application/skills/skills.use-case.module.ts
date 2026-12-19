import { Module } from '@harnesys/brix';
import { CreateOrgSkillUseCase } from './create-org-skill.use-case.ts';
import { DeleteOrgSkillUseCase } from './delete-org-skill.use-case.ts';
import { DiscoverRepoSkillsUseCase } from './discover-repo-skills.use-case.ts';
import { GetEffectiveSkillsUseCase } from './get-effective-skills.use-case.ts';
import { InstallBundledSkillUseCase } from './install-bundled-skill.use-case.ts';
import { InstallRepoSkillsUseCase } from './install-repo-skills.use-case.ts';
import { ListOrgSkillsUseCase } from './list-org-skills.use-case.ts';
import { ReloadOrgSkillsUseCase } from './reload-org-skills.use-case.ts';
import { RestoreSystemSkillUseCase } from './restore-system-skill.use-case.ts';
import { SearchSkillsUseCase } from './search-skills.use-case.ts';
import { SkillsToolsProvider } from './skills-tools.provider.ts';
import { UpdateInstalledSkillUseCase } from './update-installed-skill.use-case.ts';

const useCases = [
  ListOrgSkillsUseCase,
  GetEffectiveSkillsUseCase,
  CreateOrgSkillUseCase,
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
  providers: [...useCases, SkillsToolsProvider],
  exports: [...useCases],
})
export class SkillsUseCaseModule {}
