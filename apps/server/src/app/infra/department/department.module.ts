import { Module } from '@harnesys/brix';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { DeskModule } from '../desk/desk.module.ts';
import { DepartmentMembershipAdapter } from './department-membership.adapter.ts';
import { DepartmentRegistryAdapter } from './department-registry.adapter.ts';

@Module({
  global: true,
  imports: [DeskModule],
  providers: [
    { provide: DepartmentRegistryPort, useClass: DepartmentRegistryAdapter },
    { provide: DepartmentMembershipPort, useClass: DepartmentMembershipAdapter },
  ],
  exports: [DepartmentRegistryPort, DepartmentMembershipPort],
})
export class DepartmentModule {}
