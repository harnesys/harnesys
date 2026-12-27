import { describe, expect, test } from 'bun:test';
import { SourceKindDescriptorSchema } from './source-kind.ts';

describe('SourceKindDescriptorSchema', () => {
  test('accepts root mount metadata and ignores unsupported supportsSearch', () => {
    const parsed = SourceKindDescriptorSchema.parse({
      id: 'google-drive',
      title: 'Google Drive folder',
      supportsRootMount: true,
      rootTitle: 'My Drive',
      supportsSearch: true,
    });
    expect(parsed).toEqual({
      id: 'google-drive',
      title: 'Google Drive folder',
      supportsRootMount: true,
      rootTitle: 'My Drive',
    });
    expect('supportsSearch' in parsed).toBe(false);
  });
});
