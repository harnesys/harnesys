import { describe, expect, test } from 'bun:test';
import { GIT_DECORATIONS_AUTO_DISABLE_MS, shouldDecorateGitFiles } from './git-decorations';

describe('git decorations mode', () => {
  test('off disables decorations regardless of status duration', () => {
    expect(shouldDecorateGitFiles('off', 10)).toBe(false);
    expect(shouldDecorateGitFiles('off', 5000)).toBe(false);
  });

  test('on always enables decorations', () => {
    expect(shouldDecorateGitFiles('on', 5000)).toBe(true);
  });

  test('auto disables decorations only for slow status queries', () => {
    expect(shouldDecorateGitFiles('auto', undefined)).toBe(true);
    expect(shouldDecorateGitFiles('auto', GIT_DECORATIONS_AUTO_DISABLE_MS)).toBe(true);
    expect(shouldDecorateGitFiles('auto', GIT_DECORATIONS_AUTO_DISABLE_MS + 1)).toBe(false);
  });
});
