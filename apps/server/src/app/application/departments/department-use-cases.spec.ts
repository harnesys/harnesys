import { describe, expect, test } from 'bun:test';
import { AgentNotFoundException } from '../../domain/agent/agent.error.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import {
  DepartmentConflictException,
  DepartmentNotFoundException,
  DepartmentValidationException,
} from '../../domain/department/department.error.ts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { CreateDepartmentUseCase } from './create-department.use-case.ts';
import { DeleteDepartmentUseCase } from './delete-department.use-case.ts';
import { UpdateDepartmentUseCase } from './update-department.use-case.ts';

const ORG_ID = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

function agentRecord(id: string, departmentId: string | null): AgentRecord {
  return {
    id,
    orgId: ORG_ID,
    name: `agent-${id}`,
    role: 'dev',
    instructions: '',
    modelId: 'model-1',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultRunDirectory: null,
    defaultWorkspaceRef: null,
    config: {},
    hooks: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

class FakeDepartments extends DepartmentRegistryPort {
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
  async update(orgId: string, id: string, patch: DepartmentPatch): Promise<DepartmentRecord> {
    const found = await this.findById(orgId, id);
    if (!found) {
      throw new DepartmentNotFoundException(id);
    }
    return Object.assign(found, patch, { updatedAt: NOW });
  }
  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
}

class FakeAgents extends AgentRegistryPort {
  rows: AgentRecord[] = [];
  async list(orgId: string): Promise<AgentRecord[]> {
    return this.rows.filter((row) => row.orgId === orgId);
  }
  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.id === id);
  }
  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return this.rows.find((row) => row.orgId === orgId && row.name === name);
  }
  async insert(rec: AgentRecord): Promise<AgentRecord> {
    this.rows.push(rec);
    return rec;
  }
  async update(orgId: string, id: string, patch: Partial<AgentRecord>): Promise<AgentRecord> {
    const found = await this.findById(orgId, id);
    if (!found) {
      throw new Error(`agent ${id} not found`);
    }
    return Object.assign(found, patch, { updatedAt: NOW });
  }
  async delete(orgId: string, id: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.orgId === orgId && row.id === id));
  }
}

describe('CreateDepartmentUseCase', () => {
  test('creates a department with lead and unique name', async () => {
    const departments = new FakeDepartments();
    const agents = new FakeAgents();
    await agents.insert(agentRecord('agent-1', null));
    const useCase = new CreateDepartmentUseCase(departments, agents);
    const created = await useCase.execute({
      orgId: ORG_ID,
      body: { name: 'Engineering', leadAgentId: 'agent-1' },
    });
    expect(created.name).toBe('Engineering');
    expect(created.leadAgentId).toBe('agent-1');
    expect(created.parentId).toBeNull();
  });

  test('rejects duplicate name and unknown lead', async () => {
    const departments = new FakeDepartments();
    const agents = new FakeAgents();
    const useCase = new CreateDepartmentUseCase(departments, agents);
    await departments.insert({
      id: 'dep-1',
      orgId: ORG_ID,
      name: 'Engineering',
      parentId: null,
      leadAgentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await expect(useCase.execute({ orgId: ORG_ID, body: { name: 'Engineering' } })).rejects.toThrow(
      DepartmentConflictException,
    );
    await expect(
      useCase.execute({ orgId: ORG_ID, body: { name: 'Ops', leadAgentId: 'ghost' } }),
    ).rejects.toThrow(AgentNotFoundException);
  });
});

describe('UpdateDepartmentUseCase', () => {
  test('renames and sets lead', async () => {
    const departments = new FakeDepartments();
    const agents = new FakeAgents();
    await agents.insert(agentRecord('agent-1', null));
    await departments.insert({
      id: 'dep-1',
      orgId: ORG_ID,
      name: 'Engineering',
      parentId: null,
      leadAgentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const useCase = new UpdateDepartmentUseCase(departments, agents);
    const updated = await useCase.execute({
      orgId: ORG_ID,
      departmentId: 'dep-1',
      body: { name: 'Platform', leadAgentId: 'agent-1' },
    });
    expect(updated.name).toBe('Platform');
    expect(updated.leadAgentId).toBe('agent-1');
  });

  test('rejects self parent, unknown lead and unknown department', async () => {
    const departments = new FakeDepartments();
    const agents = new FakeAgents();
    await departments.insert({
      id: 'dep-1',
      orgId: ORG_ID,
      name: 'Engineering',
      parentId: null,
      leadAgentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const useCase = new UpdateDepartmentUseCase(departments, agents);
    await expect(
      useCase.execute({ orgId: ORG_ID, departmentId: 'dep-1', body: { parentId: 'dep-1' } }),
    ).rejects.toThrow(DepartmentValidationException);
    await expect(
      useCase.execute({ orgId: ORG_ID, departmentId: 'dep-1', body: { leadAgentId: 'ghost' } }),
    ).rejects.toThrow(AgentNotFoundException);
    await expect(
      useCase.execute({ orgId: ORG_ID, departmentId: 'ghost', body: { name: 'X' } }),
    ).rejects.toThrow(DepartmentNotFoundException);
  });
});

describe('DeleteDepartmentUseCase', () => {
  test('clears departmentId on member agents', async () => {
    const departments = new FakeDepartments();
    const agents = new FakeAgents();
    await agents.insert(agentRecord('agent-1', 'dep-1'));
    await agents.insert(agentRecord('agent-2', null));
    await departments.insert({
      id: 'dep-1',
      orgId: ORG_ID,
      name: 'Engineering',
      parentId: null,
      leadAgentId: 'agent-1',
      createdAt: NOW,
      updatedAt: NOW,
    });
    const useCase = new DeleteDepartmentUseCase(departments, agents);
    await useCase.execute({ orgId: ORG_ID, departmentId: 'dep-1' });
    expect(await departments.findById(ORG_ID, 'dep-1')).toBeUndefined();
    expect((await agents.findById(ORG_ID, 'agent-1'))?.departmentId).toBeNull();
    expect((await agents.findById(ORG_ID, 'agent-2'))?.departmentId).toBeNull();
  });
});
