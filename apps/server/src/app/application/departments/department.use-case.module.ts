import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { NotificationsUseCaseModule } from '../notifications/notifications-use-case.module.ts';
import { AddDepartmentMemberUseCase } from './add-department-member.use-case.ts';
import { CreateDepartmentUseCase } from './create-department.use-case.ts';
import { DeleteDepartmentUseCase } from './delete-department.use-case.ts';
import { DepartmentLeadRepair } from './department-lead-repair.ts';
import { DepartmentMembershipService } from './department-membership.service.ts';
import { GetDepartmentUseCase } from './get-department.use-case.ts';
import { GetDepartmentChainUseCase } from './get-department-chain.use-case.ts';
import { ListDepartmentsUseCase } from './list-departments.use-case.ts';
import { RemoveDepartmentMemberUseCase } from './remove-department-member.use-case.ts';
import { UpdateDepartmentUseCase } from './update-department.use-case.ts';
import { UpdateDepartmentMemberUseCase } from './update-department-member.use-case.ts';

const useCases = [
  ListDepartmentsUseCase,
  GetDepartmentUseCase,
  GetDepartmentChainUseCase,
  CreateDepartmentUseCase,
  UpdateDepartmentUseCase,
  DeleteDepartmentUseCase,
  AddDepartmentMemberUseCase,
  UpdateDepartmentMemberUseCase,
  RemoveDepartmentMemberUseCase,
];

const providers = [DepartmentLeadRepair, DepartmentMembershipService, ...useCases];

@Module({
  imports: [ActorUseCaseModule, NotificationsUseCaseModule],
  providers,
  exports: providers,
})
export class DepartmentUseCaseModule {}
