import { describe, expect, test } from 'bun:test';
import { useWorkflowsFilter } from './workflows-filter.store';

describe('workflows filter store', () => {
  test('toggles archived visibility for workflows, runs and threads independently', () => {
    const state = useWorkflowsFilter.getState();
    expect(state.showArchivedWorkflows).toBe(false);
    expect(state.showArchivedRuns).toBe(false);
    expect(state.showArchivedThreads).toBe(false);
    state.toggleShowArchivedWorkflows();
    state.toggleShowArchivedRuns();
    state.toggleShowArchivedThreads();
    expect(useWorkflowsFilter.getState().showArchivedWorkflows).toBe(true);
    expect(useWorkflowsFilter.getState().showArchivedRuns).toBe(true);
    expect(useWorkflowsFilter.getState().showArchivedThreads).toBe(true);
    state.toggleShowArchivedRuns();
    expect(useWorkflowsFilter.getState().showArchivedRuns).toBe(false);
  });
});
