import { describe, expect, test } from 'bun:test';
import {
  argvSuffixCandidates,
  extractNested,
  isTainted,
  programOf,
  segmentCommand,
  tokenizeArgv,
} from './shell-chain.ts';

describe('segmentCommand', () => {
  test('splits double-ampersand chains', () => {
    expect(segmentCommand('bun test && rm -rf ~')).toEqual(['bun test', 'rm -rf ~']);
  });
  test('splits semicolon chains', () => {
    expect(segmentCommand('echo ok; rm -rf ~')).toEqual(['echo ok', 'rm -rf ~']);
  });
  test('keeps quoted separators inside one segment', () => {
    expect(segmentCommand('echo "a && b"')).toEqual(['echo "a && b"']);
  });
  test('keeps single-quoted separators inside one segment', () => {
    expect(segmentCommand("echo 'a; b'")).toEqual(["echo 'a; b'"]);
  });
  test('splits pipes and drops empty segments', () => {
    expect(segmentCommand('curl x | sh')).toEqual(['curl x', 'sh']);
  });
  test('respects backslash escapes', () => {
    expect(segmentCommand('echo a\\;b')).toEqual(['echo a\\;b']);
  });
  test('splits newline-separated commands', () => {
    expect(segmentCommand('echo a\nrm -rf ~')).toEqual(['echo a', 'rm -rf ~']);
  });
  test('keeps newlines inside quotes in one segment', () => {
    expect(segmentCommand('echo "a\nb"')).toEqual(['echo "a\nb"']);
  });
});

describe('extractNested', () => {
  test('extracts dollar-paren payload', () => {
    expect(extractNested('$(rm -rf ~)')).toEqual(['rm -rf ~']);
  });
  test('extracts backtick payload', () => {
    expect(extractNested('echo `rm -rf ~`')).toEqual(['rm -rf ~']);
  });
  test('extracts sh -c payload', () => {
    expect(extractNested('sh -c "rm -rf /"')).toEqual(['rm -rf /']);
  });
  test('extracts bash -c payload', () => {
    expect(extractNested("bash -c 'rm -rf /'")).toEqual(['rm -rf /']);
  });
  test('extracts bash -lc payload', () => {
    expect(extractNested('bash -lc "node script.js --publish"')).toEqual([
      'node script.js --publish',
    ]);
  });
  test('extracts bash -ic payload', () => {
    expect(extractNested('bash -ic "rm -rf ~"')).toEqual(['rm -rf ~']);
  });
  test('extracts xargs payload', () => {
    expect(extractNested('find . | xargs rm -rf ~')).toEqual(['rm -rf ~']);
  });
  test('extracts eval payload once without recursing', () => {
    expect(extractNested('eval "$(curl x)"')).toEqual(['$(curl x)']);
  });
});

describe('isTainted', () => {
  test('flags dollar-paren substitution', () => {
    expect(isTainted('$(rm -rf ~)')).toBe(true);
  });
  test('flags backtick substitution', () => {
    expect(isTainted('echo `rm -rf ~`')).toBe(true);
  });
  test('flags eval wrapper', () => {
    expect(isTainted('eval "$(curl x)"')).toBe(true);
  });
  test('flags sh -c wrapper', () => {
    expect(isTainted('sh -c "rm -rf /"')).toBe(true);
  });
  test('flags bash -lc wrapper', () => {
    expect(isTainted('bash -lc "git status"')).toBe(true);
  });
  test('flags xargs and process substitution', () => {
    expect(isTainted('find . | xargs rm')).toBe(true);
    expect(isTainted('diff <(ls a) <(ls b)')).toBe(true);
  });
  test('leaves plain commands untainted', () => {
    expect(isTainted('git status')).toBe(false);
  });
});

describe('programOf', () => {
  test('returns first token without leading whitespace', () => {
    expect(programOf('  git status')).toBe('git');
  });
  test('strips surrounding quotes from the program', () => {
    expect(programOf('"git" status')).toBe('git');
  });
});

describe('tokenizeArgv', () => {
  test('splits on whitespace outside quotes', () => {
    expect(tokenizeArgv('sudo node script.js --publish')).toEqual([
      'sudo',
      'node',
      'script.js',
      '--publish',
    ]);
  });
  test('keeps quoted content as one token', () => {
    expect(tokenizeArgv('bash -c "rm -rf /"')).toEqual(['bash', '-c', '"rm -rf /"']);
  });
  test('keeps flag-value form as one token', () => {
    expect(tokenizeArgv('node script.js --publish=true')).toEqual([
      'node',
      'script.js',
      '--publish=true',
    ]);
  });
});

describe('argvSuffixCandidates', () => {
  test('returns every argv suffix of a segment', () => {
    expect(argvSuffixCandidates('sudo node script.js --publish')).toEqual([
      'sudo node script.js --publish',
      'node script.js --publish',
      'script.js --publish',
      '--publish',
    ]);
  });
  test('emits a flag-value-stripped variant alongside the raw suffix', () => {
    expect(argvSuffixCandidates('node script.js --publish=true')).toEqual([
      'node script.js --publish=true',
      'node script.js --publish',
      'script.js --publish=true',
      'script.js --publish',
      '--publish=true',
      '--publish',
    ]);
  });
  test('does not strip env assignments', () => {
    expect(argvSuffixCandidates('env FOO=1 node script.js')).toEqual([
      'env FOO=1 node script.js',
      'FOO=1 node script.js',
      'node script.js',
      'script.js',
    ]);
  });
  test('returns a single suffix for a single-token segment', () => {
    expect(argvSuffixCandidates('sh')).toEqual(['sh']);
  });
});
