import { describe, expect, test } from 'bun:test';
import { type InspectorTab, useDeskStore } from './desk.store';

describe('desk inspector store', () => {
  test('supports thread settings tab and starts with inspector closed', () => {
    const store = useDeskStore.getState();
    expect(store.inspectorOpen).toBe(false);
    const tab: InspectorTab = 'settings';
    store.setInspectorTab(tab);
    store.setInspectorOpen(true);
    expect(useDeskStore.getState().inspectorTab).toBe('settings');
    expect(useDeskStore.getState().inspectorOpen).toBe(true);
    store.setInspectorTab('inspector');
    store.setInspectorOpen(false);
  });
});
