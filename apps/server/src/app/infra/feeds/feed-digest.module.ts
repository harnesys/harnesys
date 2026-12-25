import { Module } from '@harnesys/brix';
import { FeedDailyDigestService } from '../../application/feeds/feed-daily-digest.service.ts';
import { FeedsUseCaseModule } from '../../application/feeds/feeds.use-case.module.ts';
import { ApprovalModule } from '../approvals/approval.module.ts';
import { IssueInfraModule } from '../issues/issue.module.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { SkillsModule } from '../skills/skills.module.ts';
import { FeedDigestWorkerAdapter } from './feed-digest.worker.ts';

@Module({
  imports: [FeedsUseCaseModule, SkillsModule, MachineHomeModule, IssueInfraModule, ApprovalModule],
  providers: [FeedDailyDigestService, FeedDigestWorkerAdapter],
  exports: [FeedDailyDigestService],
})
export class FeedDigestInfraModule {}
