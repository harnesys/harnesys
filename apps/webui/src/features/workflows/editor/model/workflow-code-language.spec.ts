import { describe, expect, test } from 'bun:test';
import { monacoLanguageForShell } from './workflow-code-language';

describe('workflow code language model', () => {
  test('maps POSIX shells to the Monaco shell language', () => {
    expect(monacoLanguageForShell('bash')).toBe('shell');
    expect(monacoLanguageForShell('zsh')).toBe('shell');
    expect(monacoLanguageForShell('sh')).toBe('shell');
  });

  test('maps powershell to the Monaco powershell language', () => {
    expect(monacoLanguageForShell('powershell')).toBe('powershell');
  });

  test('falls back to shell for unknown shells', () => {
    expect(monacoLanguageForShell('')).toBe('shell');
    expect(monacoLanguageForShell('fish')).toBe('shell');
  });
});
