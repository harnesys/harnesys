import { describe, expect, test } from 'bun:test';
import { addSourceFieldsSchema } from './add-source-fields';

const base = {
  tab: 'addon-cloud' as const,
  destinationPath: '/tmp/dest',
  url: '',
  addonId: 'addon',
  sourceKindId: 'kind',
  folderId: 'folder',
  uiVisibility: 'host' as const,
};

describe('addSourceFieldsSchema visibility', () => {
  test('rejects host visibility for add-on sources', () => {
    const result = addSourceFieldsSchema.safeParse(base);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes('uiVisibility'))).toBe(true);
    }
  });

  test('rejects host visibility for SSH sources', () => {
    const result = addSourceFieldsSchema.safeParse({
      ...base,
      tab: 'folder',
      connectionId: 'conn-1',
      addonId: '',
      sourceKindId: '',
      folderId: '',
      destinationPath: '/srv/repo',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes('uiVisibility'))).toBe(true);
    }
  });

  test('allows host visibility for host-bound folder sources', () => {
    const result = addSourceFieldsSchema.safeParse({
      ...base,
      tab: 'folder',
      destinationPath: '/srv/repo',
      addonId: '',
      sourceKindId: '',
      folderId: '',
      hostId: 'node-1',
    });
    expect(result.success).toBe(true);
  });
});
