import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { findBinary, powershellZipExtractCommand } from './ripgrep.ts';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'harnesys-ripgrep-spec-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('powershellZipExtractCommand', () => {
  test('uses .NET zip APIs instead of Expand-Archive', () => {
    const command = powershellZipExtractCommand(
      String.raw`C:\Users\runner\ripgrep.zip`,
      String.raw`C:\Temp\extract`,
    );
    expect(command).not.toContain('Expand-Archive');
    expect(command).toContain('System.IO.Compression.ZipFile');
    expect(command).toContain(String.raw`OpenRead('C:\Users\runner\ripgrep.zip')`);
    expect(command).toContain("Join-Path 'C:\\Temp\\extract' $entry.FullName");
    expect(command).toContain('ExtractToFile');
    expect(command).toContain("$ErrorActionPreference = 'Stop'");
  });

  test('escapes single quotes in paths', () => {
    const command = powershellZipExtractCommand(
      String.raw`C:\it's\ripgrep.zip`,
      String.raw`C:\it's\extract`,
    );
    expect(command).toContain(String.raw`OpenRead('C:\it''s\ripgrep.zip')`);
    expect(command).toContain(String.raw`Join-Path 'C:\it''s\extract'`);
  });
});

describe('findBinary', () => {
  test('finds a binary nested inside the release directory, case-insensitively', () => {
    const extract = join(root, 'nested');
    const binaryDir = join(extract, 'ripgrep-16.0.0-x86_64-pc-windows-msvc');
    const binary = join(binaryDir, 'RG.EXE');
    mkdirSync(binaryDir, { recursive: true });
    writeFileSync(binary, '');
    expect(findBinary(extract, 'rg.exe')).toBe(resolve(binary));
  });

  test('returns undefined when the binary is absent', () => {
    const extract = join(root, 'missing');
    mkdirSync(join(extract, 'doc'), { recursive: true });
    writeFileSync(join(extract, 'doc', 'README.md'), '');
    expect(findBinary(extract, 'rg.exe')).toBeUndefined();
  });
});
