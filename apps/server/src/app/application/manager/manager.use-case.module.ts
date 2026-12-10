import { Module } from '@harnesys/brix';
import { UsageUseCaseModule } from '../usage/usage.use-case.module.ts';
import { ManagerToolsProvider } from './manager-tools.provider.ts';

@Module({
  imports: [UsageUseCaseModule],
  providers: [ManagerToolsProvider],
})
export class ManagerUseCaseModule {}
