import { describe, expect, test } from 'bun:test';
import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';
import { RunAdmissionPort, type RunAdmissionUsage } from '../../domain/fleet/run-admission.port.ts';
import type { RunCapacityDecision } from '../../domain/fleet/run-capacity.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { OrgDailyBudgetLimitPort } from '../../domain/usage/org-daily-budget.port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { FakeBoards, FakeOrgStore } from '../capacity/capacity.fakes.ts';
import { MemoryIssues } from '../issues/create-issue.use-case.fakes.ts';
import { AdmitAgentStepUseCase } from './admit-agent-step.use-case.ts';
import { AdmitRunCapacityUseCase } from './admit-run-capacity.use-case.ts';

class Settings extends OrgSettingsPort {
  get(): OrgSettings {
    return { timezone: 'UTC' } as OrgSettings;
  }
  async load(): Promise<OrgSettings> {
    return this.get();
  }
  async set(_orgId: string, _patch: OrgSettingsPatch): Promise<OrgSettings> {
    return this.get();
  }
  evict(): void {}
}

class BudgetLimit extends OrgDailyBudgetLimitPort {
  constructor(private readonly value: number | null) {
    super();
  }
  async limitUsd(): Promise<number | null> {
    return this.value;
  }
}

class RecordedUsage extends UsagePort {
  readonly marks: string[] = [];

  constructor(private readonly input: { orgSpent?: number; agentSpent?: number }) {
    super();
  }

  override async sumOrgDayCostUsd() {
    return this.input.orgSpent ?? 0;
  }

  async sumAgentDayCostUsd() {
    return this.input.agentSpent ?? 0;
  }

  async markBudgetMark(_orgId: string, _id: string, scope: string) {
    this.marks.push(scope);
    return true;
  }

  report(): never {
    throw new Error('not used');
  }

  summary(): never {
    throw new Error('not used');
  }

  record(): never {
    throw new Error('not used');
  }

  sumRunTokens(): never {
    throw new Error('not used');
  }

  sumCostUsdByRunIds(): never {
    throw new Error('not used');
  }

  runCostsByRunIds(): never {
    throw new Error('not used');
  }

  runsReport(): never {
    throw new Error('not used');
  }

  issuesReport(): never {
    throw new Error('not used');
  }

  reprice(): never {
    throw new Error('not used');
  }

  getPriceOverride(): never {
    throw new Error('not used');
  }

  listPriceOverrides(): never {
    throw new Error('not used');
  }

  setPriceOverride(): never {
    throw new Error('not used');
  }

  deletePriceOverride(): never {
    throw new Error('not used');
  }
}

class CapacityAdmission extends RunAdmissionPort {
  constructor(private readonly capacity: RunCapacityDecision | undefined) {
    super();
  }

  async admit(): Promise<RunCapacityDecision> {
    return this.capacity ?? { kind: 'allowed' };
  }

  async release(): Promise<void> {}

  async usage(): Promise<RunAdmissionUsage> {
    return { organization: 0, boards: new Map(), columns: new Map(), agents: new Map(), queued: 0 };
  }

  async reconcile(): Promise<void> {}
}

const AGENT = { id: 'agent-1', name: 'Worker', config: {}, budgetUsdDaily: null };

function useCase(input: {
  orgSpent?: number;
  agentSpent?: number;
  orgLimit?: number | null;
  capacity?: RunCapacityDecision;
}) {
  const usage = new RecordedUsage(input);
  const admitRun = new AdmitRunCapacityUseCase(
    new Settings(),
    new FakeOrgStore(),
    new MemoryIssues(),
    new FakeBoards([]),
    new CapacityAdmission(input.capacity),
  );
  return {
    useCase: new AdmitAgentStepUseCase(
      new Settings(),
      new BudgetLimit(input.orgLimit ?? null),
      usage,
      admitRun,
    ),
    marks: usage.marks,
  };
}

const REQUEST = {
  orgId: 'org-1',
  runId: 'run-1',
  workflowRunId: 'wf-run-1',
  stepPathKey: 'root/agent:verify',
  attempt: 1,
  retry: false,
  agent: AGENT,
  trigger: { kind: 'chat' as const, id: 'thread-1' },
};

describe('AdmitAgentStepUseCase', () => {
  test('denies when the org daily budget is exhausted', async () => {
    const { useCase: subject, marks } = useCase({ orgSpent: 10, orgLimit: 10 });
    const decision = await subject.admit(REQUEST);
    expect(decision).toMatchObject({ kind: 'denied', code: 'org_daily_budget_exceeded' });
    expect(marks).toContain('org_day');
  });

  test('denies when the agent daily budget is exhausted on retry too', async () => {
    const { useCase: subject } = useCase({ agentSpent: 5 });
    const decision = await subject.admit({
      ...REQUEST,
      attempt: 2,
      retry: true,
      agent: { ...AGENT, budgetUsdDaily: 5 },
    });
    expect(decision).toMatchObject({ kind: 'denied', code: 'agent_daily_budget_exceeded' });
  });

  test('passes capacity to the admission decision with reason and position', async () => {
    const { useCase: subject } = useCase({
      capacity: {
        kind: 'queued',
        reason: 'agent busy',
        scope: { kind: 'agent', id: 'agent-1', label: 'Worker', limit: 1 },
        limit: 1,
        usage: 1,
        position: 1,
      },
    });
    const decision = await subject.admit(REQUEST);
    expect(decision).toMatchObject({ kind: 'queued', reason: 'agent busy', scope: 'agent' });
  });

  test('allows when budgets and capacity pass', async () => {
    const { useCase: subject } = useCase({});
    await expect(subject.admit(REQUEST)).resolves.toEqual({ kind: 'allowed' });
  });
});
