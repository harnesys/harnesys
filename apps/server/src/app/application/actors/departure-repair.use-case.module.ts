import { Module } from '@harnesys/brix';
import { DepartmentUseCaseModule } from '../departments/department.use-case.module.ts';
import { IssueAssignmentUseCaseModule } from '../issues/issue-assignment.use-case.module.ts';
import { ThreadUseCaseModule } from '../threads/thread.use-case.module.ts';
import { ActorUseCaseModule } from './actor.use-case.module.ts';
import { RepairDeparturesUseCase } from './repair-departures.use-case.ts';

@Module({
  imports: [
    ActorUseCaseModule,
    DepartmentUseCaseModule,
    IssueAssignmentUseCaseModule,
    ThreadUseCaseModule,
  ],
  providers: [RepairDeparturesUseCase],
  exports: [RepairDeparturesUseCase],
})
export class DepartureRepairUseCaseModule {}
