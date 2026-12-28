import { describe, expect, test } from 'bun:test';
import { posix, win32 } from 'node:path';
import { isSameOrNestedPath, sourcePathKey } from '../../domain/source/source-path.ts';
import { assertSourcePathShape } from './source-destination.local.adapter.ts';

describe('assertSourcePathShape', () => {
  test('accepts Windows absolute paths with backslashes and forward slashes', () => {
    expect(() =>
      assertSourcePathShape('C:\\Users\\mikestotik\\Desktop\\Test Org', win32),
    ).not.toThrow();
    expect(() =>
      assertSourcePathShape('C:/Users/mikestotik/Desktop/Test Org', win32),
    ).not.toThrow();
    expect(() => assertSourcePathShape('\\\\server\\share\\Test Org', win32)).not.toThrow();
  });

  test('rejects Windows relative and drive-relative paths', () => {
    expect(() => assertSourcePathShape('Test Org', win32)).toThrow('must be absolute');
    expect(() => assertSourcePathShape('C:Test Org', win32)).toThrow('must be absolute');
  });

  test('rejects parent segments in both Windows separator styles', () => {
    expect(() => assertSourcePathShape('C:\\Users\\..\\secret', win32)).toThrow('parent segment');
    expect(() => assertSourcePathShape('C:/Users/../secret', win32)).toThrow('parent segment');
    expect(() => assertSourcePathShape('C:\\Users\\secret\0', win32)).toThrow('NUL byte');
  });

  test('keeps POSIX validation semantics', () => {
    expect(() => assertSourcePathShape('/home/user/Test Org', posix)).not.toThrow();
    expect(() => assertSourcePathShape('home/user/Test Org', posix)).toThrow('must be absolute');
    expect(() => assertSourcePathShape('/home/../secret', posix)).toThrow('parent segment');
  });
});

describe('sourcePathKey', () => {
  test('normalizes Windows separators and case', () => {
    expect(sourcePathKey('C:\\Users\\Mike\\Test Org')).toBe(
      sourcePathKey('c:/users/mike/test org'),
    );
    expect(
      isSameOrNestedPath(
        sourcePathKey('C:\\Users\\Mike\\Test Org\\nested'),
        sourcePathKey('c:/users/mike/test org'),
      ),
    ).toBe(true);
  });
});
