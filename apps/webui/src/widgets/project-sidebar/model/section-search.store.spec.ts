import { beforeEach, describe, expect, test } from 'bun:test';
import { isSectionSearchOpen, useSectionSearchStore } from './section-search.store';

function resetSection(section: 'feeds' | 'dashboards') {
  useSectionSearchStore.setState((state) => ({
    queries: { ...state.queries, [section]: '' },
    open: { ...state.open, [section]: false },
    pendingFocus: null,
  }));
}

describe('section search store focus requests', () => {
  beforeEach(() => {
    resetSection('feeds');
    resetSection('dashboards');
  });

  test('explicitly opening a section requests focus until consumed', () => {
    useSectionSearchStore.getState().toggleOpen('feeds');
    expect(useSectionSearchStore.getState().open.feeds).toBe(true);
    expect(useSectionSearchStore.getState().pendingFocus).toBe('feeds');
    useSectionSearchStore.getState().clearFocusRequest('feeds');
    expect(useSectionSearchStore.getState().pendingFocus).toBeNull();
  });

  test('restoring a persisted query does not request focus', () => {
    useSectionSearchStore.getState().setQuery('feeds', 'alerts');
    expect(isSectionSearchOpen(useSectionSearchStore.getState(), 'feeds')).toBe(true);
    expect(useSectionSearchStore.getState().pendingFocus).toBeNull();
    useSectionSearchStore.getState().clearFocusRequest('feeds');
    expect(useSectionSearchStore.getState().pendingFocus).toBeNull();
  });

  test('closing clears the query and any pending focus for that section', () => {
    useSectionSearchStore.getState().toggleOpen('feeds');
    expect(useSectionSearchStore.getState().pendingFocus).toBe('feeds');
    useSectionSearchStore.getState().toggleOpen('feeds');
    expect(useSectionSearchStore.getState().open.feeds).toBe(false);
    expect(useSectionSearchStore.getState().queries.feeds).toBe('');
    expect(useSectionSearchStore.getState().pendingFocus).toBeNull();
  });
});
