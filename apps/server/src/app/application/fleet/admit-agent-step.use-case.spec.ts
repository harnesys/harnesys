import { describe, expect, test } from 'bun:test';
import type { OrgSettings, OrgSettingsPatch } from '@harnesys/contracts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { OrgDailyBudgetLimitPort } from '../../domain/usage/org-daily-budget.port.ts';
import type { UsagePort } from '../../domain/usage/usage-port.ts';
import type { AdmitRunCapacityUseCase } from './admit-run-capacity.use-case.ts';
import { AdmitAgentStepUseCase } from './admit-agent-step.use-case.ts';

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

const AGENT = { id: 'agent-1', name: 'Worker', config: {}, budgetUsdDaily: null };

function useCase(input: {
  orgSpent?: number;
  agentSpent?: number;
  orgLimit?: number | null;
  capacity?: { kind: 'allowed' } | { kind: 'queued'; reason: string; scope: { kind: string } };
}) {
  const marks: string[] = [];
  const usage = {
    async sumOrgDayCostUsd() {
      return input.orgSpent ?? 0;
    },
    async sumAgentDayCostUsd() {
      return input.agentSpent ?? 0;
    },
    async markBudgetMark(_orgId: string, _id: string, scope: string) {
      marks.push(scope);
      return true;
    },
  } as unknown as UsagePort;
  const admitRun = {
    async execute() {
      return input.capacity ?? { kind: 'allowed' as const };
    },
  } as unknown as AdmitRunCapacityUseCase;
  return {
    useCase: new AdmitAgentStepUseCase(
      new Settings(),
      new BudgetLimit(input.orgLimit ?? null),
      usage,
      admitRun,
    ),
    marks,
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
      capacity: { kind: 'queued', reason: 'agent busy', scope: { kind: 'agent' } },
    });
    const decision = await subject.admit(REQUEST);
    expect(decision).toMatchObject({ kind: 'queued', reason: 'agent busy', scope: 'agent' });
  });

  test('allows when budgets and capacity pass', async () => {
    const { useCase: subject } = useCase({});
    await expect(subject.admit(REQUEST)).resolves.toEqual({ kind: 'allowed' });
  });
});
