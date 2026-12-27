import { beforeEach, describe, expect, test } from 'bun:test';
import {
  archiveViewFor,
  archiveViewLabel,
  filterByArchiveView,
  getArchiveView,
  isSidebarArchiveSection,
  matchesArchiveView,
  normalizeArchiveView,
  SIDEBAR_ARCHIVE_VIEW_DEFAULT,
  useArchiveViewStore,
} from './archive-view.store';

describe('sidebar archive view store', () => {
  beforeEach(() => {
    useArchiveViewStore.setState({ views: {} });
  });

  test('defaults to list and toggles between list and archived', () => {
    expect(SIDEBAR_ARCHIVE_VIEW_DEFAULT).toBe('list');
    expect(getArchiveView('workflows')).toBe('list');
    useArchiveViewStore.getState().toggle('workflows');
    expect(getArchiveView('workflows')).toBe('archived');
    expect(archiveViewLabel(getArchiveView('workflows'))).toBe('Archived');
    useArchiveViewStore.getState().toggle('workflows');
    expect(getArchiveView('workflows')).toBe('list');
    expect(archiveViewLabel(getArchiveView('workflows'))).toBe('List');
  });

  test('keeps archive view isolated per section', () => {
    useArchiveViewStore.getState().toggle('workflows');
    expect(getArchiveView('workflows')).toBe('archived');
    expect(getArchiveView('issues')).toBe('list');
    expect(getArchiveView('dashboards')).toBe('list');
    expect(useArchiveViewStore.getState().views).toEqual({ workflows: 'archived' });
    useArchiveViewStore.getState().setView('issues', 'archived');
    expect(getArchiveView('workflows')).toBe('archived');
    expect(getArchiveView('issues')).toBe('archived');
    useArchiveViewStore.getState().toggle('workflows');
    expect(getArchiveView('workflows')).toBe('list');
    expect(getArchiveView('issues')).toBe('archived');
  });

  test('setView normalizes unknown values and migration falls back to list', () => {
    useArchiveViewStore.getState().setView('issues', 'archived');
    expect(getArchiveView('issues')).toBe('archived');
    useArchiveViewStore.getState().setView('issues', 'bogus' as never);
    expect(getArchiveView('issues')).toBe('list');
    expect(normalizeArchiveView(undefined)).toBe('list');
    expect(normalizeArchiveView('archived')).toBe('archived');
    expect(archiveViewFor({ issues: 'archived' }, 'workflows')).toBe('list');
  });

  test('recognizes sections that support archive view', () => {
    expect(isSidebarArchiveSection('issues')).toBe(true);
    expect(isSidebarArchiveSection('workflows')).toBe(true);
    expect(isSidebarArchiveSection('terminal')).toBe(true);
    expect(isSidebarArchiveSection('git')).toBe(false);
    expect(isSidebarArchiveSection('projects')).toBe(false);
    expect(isSidebarArchiveSection('feeds')).toBe(false);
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
