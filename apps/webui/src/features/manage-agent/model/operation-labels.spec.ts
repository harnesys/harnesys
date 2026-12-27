import { describe, expect, test } from 'bun:test';
import { isKnownOperation, operationLabel } from './operation-labels';

describe('operation labels', () => {
  test('labels tool policy keys, including action keys', () => {
    expect(operationLabel('tool:shell')).toEqual({
      label: 'Shell',
      description: 'Allows shell without asking',
    });
    expect(operationLabel('tool:write_file')).toEqual({
      label: 'Write file',
      description: 'Allows write_file without asking',
    });
    expect(operationLabel('tool:terminal:read')).toEqual({
      label: 'Terminal · read',
      description: 'Allows read on terminal without asking',
    });
    expect(isKnownOperation('tool:shell')).toBe(true);
    expect(isKnownOperation('tool:terminal:read')).toBe(true);
  });

  test('does not treat legacy operation keys as known policy labels', () => {
    expect(isKnownOperation('process')).toBe(false);
    expect(isKnownOperation('fs.write')).toBe(false);
    expect(operationLabel('process')).toEqual({
      label: 'process',
      description: 'Legacy rule key',
    });
  });
});
