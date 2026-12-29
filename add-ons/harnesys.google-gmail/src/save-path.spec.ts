import { describe, expect, test } from 'bun:test';
import { AddonError } from '@harnesys/sdk';
import { absoluteSavePathOf } from './save-path.ts';

describe('absoluteSavePathOf', () => {
  test('accepts an absolute path', () => {
    expect(absoluteSavePathOf('/Users/me/Projects/App/inbox/invoice.pdf')).toBe(
      '/Users/me/Projects/App/inbox/invoice.pdf',
    );
  });

  test('rejects a workspace-relative path', () => {
    expect(() => absoluteSavePathOf('inbox/invoice.pdf')).toThrow(AddonError);
  });

  test('rejects a file URL', () => {
    expect(() => absoluteSavePathOf('file:///Users/me/invoice.pdf')).toThrow(AddonError);
  });
});
