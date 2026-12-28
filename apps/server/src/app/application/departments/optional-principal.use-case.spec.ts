import { describe, expect, test } from 'bun:test';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { CreateDepartmentUseCase } from './create-department.use-case.ts';
import { ListDepartmentsUseCase } from './list-departments.use-case.ts';

const ORG = 'org-1';

class MemoryDepartments extends DepartmentRegistryPort {
  rows: DepartmentRecord[] = [];

  async list(orgId: string): Promise<DepartmentRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<DepartmentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }

  async findByName(orgId: string, name: string): Promise<DepartmentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }

  async insert(rec: DepartmentRecord): Promise<DepartmentRecord> {
    this.rows.push(rec);
    return rec;
  }

  async update(orgId: string, id: string, patch: { name?: string }): Promise<DepartmentRecord> {
    const current = await this.findById(orgId, id);
    if (current === undefined) {
      throw new Error(`missing department ${id}`);
    }
    const updated = { ...current, ...patch };
    this.rows = this.rows.map((row) => (row.id === id ? updated : row));
    return updated;
  }

  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
}

class EmptyMemberships extends DepartmentMembershipPort {
  async listByOrg(): Promise<DepartmentMemberRecord[]> {
    return [];
  }
  async listByDepartment(): Promise<DepartmentMemberRecord[]> {
    return [];
  }
  async listByActor(): Promise<DepartmentMemberRecord[]> {
    return [];
  }
  async find(): Promise<DepartmentMemberRecord | null> {
    return null;
  }
  async upsert(member: DepartmentMemberRecord): Promise<DepartmentMemberRecord> {
    return member;
  }
  async update(): Promise<DepartmentMemberRecord | null> {
    return null;
  }
  async remove(): Promise<void> {}
}

function principal(capabilities: string[]): Principal {
  return { kind: 'user', userId: 'admin-session', orgId: ORG, capabilities, isHostAdmin: false };
}

function listCase() {
  const departments = new MemoryDepartments();
  return {
    departments,
    useCase: new ListDepartmentsUseCase(departments, new EmptyMemberships(), {
      listAll: async () => [],
    } as never),
  };
}

function createCase() {
  const departments = new MemoryDepartments();
  return {
    departments,
    useCase: new CreateDepartmentUseCase(
      departments,
      new EmptyMemberships(),
      { setLead: async () => null } as never,
      { listAll: async () => [] } as never,
    ),
  };
}

describe('department use cases optional principal', () => {
  test('REST list still requires desk.read', async () => {
    const { useCase } = listCase();
    await expect(useCase.execute({ principal: principal([]), orgId: ORG })).rejects.toThrow(
      'desk.read capability is required',
    );
  });

  test('trusted list omits the principal', async () => {
    const { useCase } = listCase();
    expect(await useCase.execute({ orgId: ORG })).toEqual({ items: [] });
  });

  test('REST create still requires member.manage and does not write', async () => {
    const { useCase, departments } = createCase();
    await expect(
      useCase.execute({
        principal: principal(['desk.read']),
        orgId: ORG,
        body: { name: 'Platform' },
      }),
    ).rejects.toThrow('member.manage capability is required');
    expect(departments.rows).toEqual([]);
  });

  test('trusted create writes a unit without a principal', async () => {
    const { useCase, departments } = createCase();
    const created = await useCase.execute({ orgId: ORG, body: { name: 'Platform' } });
    expect(created).toMatchObject({
      orgId: ORG,
      name: 'Platform',
      kind: 'department',
      parentId: null,
      lead: null,
      members: [],
    });
    expect(departments.rows).toHaveLength(1);
  });
});
