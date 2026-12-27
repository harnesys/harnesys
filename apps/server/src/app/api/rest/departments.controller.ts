import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type {
  AddDepartmentMemberBody,
  CreateDepartmentBody,
  DepartmentChainQuery,
  DepartmentChainResponse,
  DepartmentPublic,
  ListDepartmentsResponse,
  UpdateDepartmentBody,
  UpdateDepartmentMemberBody,
} from '@harnesys/contracts';
import {
  AddDepartmentMemberBodySchema,
  CreateDepartmentBodySchema,
  DepartmentChainQuerySchema,
  UpdateDepartmentBodySchema,
  UpdateDepartmentMemberBodySchema,
} from '@harnesys/contracts';
import { AddDepartmentMemberUseCase } from '../../application/departments/add-department-member.use-case.ts';
import { CreateDepartmentUseCase } from '../../application/departments/create-department.use-case.ts';
import { DeleteDepartmentUseCase } from '../../application/departments/delete-department.use-case.ts';
import { GetDepartmentUseCase } from '../../application/departments/get-department.use-case.ts';
import { GetDepartmentChainUseCase } from '../../application/departments/get-department-chain.use-case.ts';
import { ListDepartmentsUseCase } from '../../application/departments/list-departments.use-case.ts';
import { RemoveDepartmentMemberUseCase } from '../../application/departments/remove-department-member.use-case.ts';
import { UpdateDepartmentUseCase } from '../../application/departments/update-department.use-case.ts';
import { UpdateDepartmentMemberUseCase } from '../../application/departments/update-department-member.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard)
@Controller('orgs/:orgId/departments')
export class DepartmentsController {
  constructor(
    private readonly listDepartments: ListDepartmentsUseCase,
    private readonly getDepartment: GetDepartmentUseCase,
    private readonly getDepartmentChain: GetDepartmentChainUseCase,
    private readonly createDepartment: CreateDepartmentUseCase,
    private readonly updateDepartment: UpdateDepartmentUseCase,
    private readonly deleteDepartment: DeleteDepartmentUseCase,
    private readonly addMemberUseCase: AddDepartmentMemberUseCase,
    private readonly updateMemberUseCase: UpdateDepartmentMemberUseCase,
    private readonly removeMemberUseCase: RemoveDepartmentMemberUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ListDepartmentsResponse> {
    return this.listDepartments.execute({ principal, orgId });
  }

  @Get(':departmentId')
  get(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<DepartmentPublic> {
    return this.getDepartment.execute({ principal, orgId, departmentId });
  }

  @Get(':departmentId/chain')
  chain(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @SessionPrincipal() principal: Principal,
    @Query(DepartmentChainQuerySchema) query: DepartmentChainQuery,
  ): Promise<DepartmentChainResponse> {
    return this.getDepartmentChain.execute({
      principal,
      orgId,
      departmentId,
      mode: query.mode,
    });
  }

  @Post()
  @HttpCode(201)
  create(
    @Param('orgId') orgId: string,
    @SessionPrincipal() principal: Principal,
    @Body(CreateDepartmentBodySchema) body: CreateDepartmentBody,
  ): Promise<DepartmentPublic> {
    return this.createDepartment.execute({ principal, orgId, body });
  }

  @Patch(':departmentId')
  update(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateDepartmentBodySchema) body: UpdateDepartmentBody,
  ): Promise<DepartmentPublic> {
    return this.updateDepartment.execute({ principal, orgId, departmentId, body });
  }

  @Delete(':departmentId')
  @HttpCode(204)
  remove(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    return this.deleteDepartment.execute({ principal, orgId, departmentId });
  }

  @Post(':departmentId/members')
  @HttpCode(201)
  addMember(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AddDepartmentMemberBodySchema) body: AddDepartmentMemberBody,
  ): Promise<DepartmentPublic> {
    return this.addMemberUseCase.execute({ principal, orgId, departmentId, body });
  }

  @Patch(':departmentId/members/:actorId')
  updateMember(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @Param('actorId') actorId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateDepartmentMemberBodySchema) body: UpdateDepartmentMemberBody,
  ): Promise<DepartmentPublic> {
    return this.updateMemberUseCase.execute({
      principal,
      orgId,
      departmentId,
      actorId,
      body,
    });
  }

  @Delete(':departmentId/members/:actorId')
  @HttpCode(204)
  removeMember(
    @Param('orgId') orgId: string,
    @Param('departmentId') departmentId: string,
    @Param('actorId') actorId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    return this.removeMemberUseCase.execute({ principal, orgId, departmentId, actorId });
  }
}
