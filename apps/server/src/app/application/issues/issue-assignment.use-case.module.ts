import { Module } from '@harnesys/brix';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { NotificationsUseCaseModule } from '../notifications/notifications-use-case.module.ts';
import { ThreadUseCaseModule } from '../threads/thread.use-case.module.ts';
import { AssignmentService } from './assignment.service.ts';
import { AssignmentNotifier } from './assignment-notifier.ts';
import { IssueDispatchReader } from './issue-dispatch-reader.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { IssueRunControlService } from './issue-run-control.service.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';
import { RuleNotifier } from './rule-notifier.ts';

const services = [
  AssignmentService,
  AssignmentNotifier,
  IssueDispatchReader,
  IssuePublicService,
  RuleDirectoryService,
  RuleNotifier,
];

@Module({
  imports: [NotificationsUseCaseModule, ThreadUseCaseModule],
  providers: [
    ...services,
    IssueRunControlService,
    { provide: IssueRunControlPort, useClass: IssueRunControlService },
  ],
  exports: [...services, IssueRunControlPort],
})
export class IssueAssignmentUseCaseModule {}
