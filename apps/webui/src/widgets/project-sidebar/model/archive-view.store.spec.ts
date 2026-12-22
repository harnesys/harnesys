import { describe, expect, test } from 'bun:test';
import {
  archiveViewLabel,
  filterByArchiveView,
  matchesArchiveView,
  normalizeArchiveView,
  SIDEBAR_ARCHIVE_VIEW_DEFAULT,
  useArchiveView,
} from './archive-view.store';

describe('sidebar archive view store', () => {
  test('defaults to list and toggles between list and archived', () => {
    expect(SIDEBAR_ARCHIVE_VIEW_DEFAULT).toBe('list');
    expect(useArchiveView.getState().view).toBe('list');
    useArchiveView.getState().toggle();
    expect(useArchiveView.getState().view).toBe('archived');
    expect(archiveViewLabel(useArchiveView.getState().view)).toBe('Archived');
    useArchiveView.getState().toggle();
    expect(useArchiveView.getState().view).toBe('list');
    expect(archiveViewLabel(useArchiveView.getState().view)).toBe('List');
  });

  test('setView normalizes unknown values and migration falls back to list', () => {
    useArchiveView.getState().setView('archived');
    expect(useArchiveView.getState().view).toBe('archived');
    useArchiveView.getState().setView('bogus' as never);
    expect(useArchiveView.getState().view).toBe('list');
    expect(normalizeArchiveView(undefined)).toBe('list');
    expect(normalizeArchiveView('archived')).toBe('archived');
  });

  test('filters items exclusively for the selected archive view', () => {
    const items = [
      { id: 'a', archived: false },
      { id: 'b', archived: true },
    ];
    expect(matchesArchiveView('list', false)).toBe(true);
    expect(matchesArchiveView('list', true)).toBe(false);
    expect(matchesArchiveView('archived', true)).toBe(true);
    expect(matchesArchiveView('archived', false)).toBe(false);
    expect(
      filterByArchiveView(items, 'list', (item) => item.archived).map((item) => item.id),
    ).toEqual(['a']);
    expect(
      filterByArchiveView(items, 'archived', (item) => item.archived).map((item) => item.id),
    ).toEqual(['b']);
  });
});
