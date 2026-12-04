import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  DirectoryChart,
  DirectoryChartQuery,
  DirectoryListing,
  DirectoryListQuery,
  DirectoryPort,
  DirectoryUnitDetail,
} from '../../ports/org-directory.ts';
import { type ToolContext } from '../../ports/tools.ts';
import { directoryCapability } from './index.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const EMPTY: DirectoryListing = {
  actors: [],
  units: [],
  ownerHealth: { activePeople: 0, agentsWithoutOwner: 0, agentsWithUnresolvedOwner: 0 },
  warnings: [],
  truncated: false,
};

const EMPTY_CHART: DirectoryChart = { roots: [], totalUnits: 0, truncated: false };

const CONTEXT = {} as ToolContext;

function toolOf(directory: DirectoryPort, name: string) {
  const created = directoryCapability.create({
    ports: { directory },
    spec: {},
    scope: SCOPE,
  });
  const found = created.tools?.find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`tool ${name} was not created`);
  }
  return found;
}

describe('directory pack tools', () => {
  test('declares all read-only tools in the catalog meta', () => {
    expect(directoryCapability.meta.tools.map((entry) => entry.name)).toEqual([
      'org_directory',
      'org_unit_get',
      'org_chart',
    ]);
  });

  test('org_directory forwards the supported filters', async () => {
    let received: DirectoryListQuery | undefined;
    const directory = {
      list: async (_scope: CapabilityScope, query: DirectoryListQuery) => {
        received = query;
        return EMPTY;
      },
      getUnit: async (): Promise<DirectoryUnitDetail> => {
        throw new Error('unused');
      },
      teamCard: async () => null,
      chart: async () => EMPTY_CHART,
    };
    const tool = toolOf(directory, 'org_directory');
    expect(tool.sideEffect).toBe('read');
    const result = await tool.execute(
      { query: 'ann', kind: 'user', departmentId: 'u1', includeDelegates: true },
      CONTEXT,
    );
    expect(result).toEqual(EMPTY);
    expect(received).toEqual({
      query: 'ann',
      kind: 'user',
      departmentId: 'u1',
      includeDelegates: true,
    });
  });

  test('org_unit_get returns an actionable error for an unknown unit', async () => {
    const directory = {
      list: async () => EMPTY,
      getUnit: async (
        _scope: CapabilityScope,
        departmentId: string,
      ): Promise<DirectoryUnitDetail> => {
        throw new Error(
          `Unit "${departmentId}" was not found in this organization. Call org_directory to list units, then retry with a valid departmentId.`,
        );
      },
      teamCard: async () => null,
      chart: async () => EMPTY_CHART,
    };
    const tool = toolOf(directory, 'org_unit_get');
    const result = (await tool.execute({ departmentId: 'missing' }, CONTEXT)) as {
      error: string;
    };
    expect(result.error).toContain('org_directory');
    expect(result.error).toContain('departmentId');
  });

  test('org_chart forwards departmentId and includeDelegates', async () => {
    let received: DirectoryChartQuery | undefined;
    const directory = {
      list: async () => EMPTY,
      getUnit: async (): Promise<DirectoryUnitDetail> => {
        throw new Error('unused');
      },
      teamCard: async () => null,
      chart: async (_scope: CapabilityScope, query: DirectoryChartQuery) => {
        received = query;
        return EMPTY_CHART;
      },
    };
    const tool = toolOf(directory, 'org_chart');
    expect(tool.sideEffect).toBe('read');
    const result = await tool.execute(
      { departmentId: 'u-platform', includeDelegates: true },
      CONTEXT,
    );
    expect(result).toEqual(EMPTY_CHART);
    expect(received).toEqual({ departmentId: 'u-platform', includeDelegates: true });
  });
});
