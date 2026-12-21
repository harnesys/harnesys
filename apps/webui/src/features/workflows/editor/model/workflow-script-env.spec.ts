import { describe, expect, test } from 'bun:test';
import {
  isValidScriptEnvKey,
  scriptEnvRowsToRecord,
  scriptEnvToRows,
  vaultPlaceholder,
} from './workflow-script-env';

describe('workflow script env model', () => {
  test('converts records to rows preserving order', () => {
    const secretRef = vaultPlaceholder('secret', 'API_KEY');
    expect(scriptEnvToRows({ API_KEY: secretRef, MODE: 'prod' })).toEqual([
      { key: 'API_KEY', value: secretRef },
      { key: 'MODE', value: 'prod' },
    ]);
    expect(scriptEnvToRows(undefined)).toEqual([]);
  });

  test('converts rows to record skipping empty keys and letting later duplicates win', () => {
    expect(
      scriptEnvRowsToRecord([
        { key: 'API_KEY', value: 'first' },
        { key: '', value: 'ignored' },
        { key: '  ', value: 'ignored' },
        { key: ' API_KEY ', value: 'second' },
        { key: 'MODE', value: '' },
      ]),
    ).toEqual({ API_KEY: 'second', MODE: '' });
  });

  test('builds vault placeholders and validates keys', () => {
    expect(vaultPlaceholder('secret', 'API_KEY')).toBe(`${'$'}{secret:API_KEY}`);
    expect(vaultPlaceholder('variable', 'REGION')).toBe(`${'$'}{var:REGION}`);
    expect(isValidScriptEnvKey('API_KEY_2')).toBe(true);
    expect(isValidScriptEnvKey('api_key')).toBe(false);
    expect(isValidScriptEnvKey('')).toBe(false);
  });
});
