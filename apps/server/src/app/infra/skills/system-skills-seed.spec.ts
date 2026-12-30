import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readSeedMarker,
  seedSystemSkills,
  sha256SkillDir,
  systemSkillUpdateAvailable,
} from './system-skills-seed.ts';

function writeSkill(root: string, name: string, body: string): void {
  const dir = join(root, 'skills', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n${body}\n`);
}

describe('seedSystemSkills', () => {
  test('seeds new skills, restores deleted ones, and overwrites modified copies', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-skill-seed-'));
    const bundled = join(root, 'bundled');
    const target = join(root, 'installed');
    try {
      writeSkill(bundled, 'alpha', 'bundled alpha');
      writeSkill(bundled, 'beta', 'bundled beta');

      const first = seedSystemSkills({ bundledRoot: bundled, targetDir: target, appVersion: '1' });
      expect(first.added.sort()).toEqual(['alpha', 'beta']);
      expect(first.drifted).toEqual([]);

      writeFileSync(join(target, 'alpha', 'SKILL.md'), 'local edit');
      rmSync(join(target, 'beta'), { recursive: true, force: true });

      const second = seedSystemSkills({
        bundledRoot: bundled,
        targetDir: target,
        appVersion: '2',
      });
      expect(second.added).toEqual([]);
      expect(second.drifted).toEqual([]);
      expect(second.synced.sort()).toEqual(['alpha', 'beta']);
      expect(readFileSync(join(target, 'alpha', 'SKILL.md'), 'utf8')).toContain('bundled alpha');
      expect(readFileSync(join(target, 'beta', 'SKILL.md'), 'utf8')).toContain('bundled beta');

      const marker = readSeedMarker(target);
      expect(marker?.appVersion).toBe('2');
      expect(marker !== undefined && systemSkillUpdateAvailable(target, marker, 'alpha')).toBe(
        false,
      );
      expect(sha256SkillDir(join(target, 'alpha'))).toBe(
        sha256SkillDir(join(bundled, 'skills', 'alpha')),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('syncs updated bundled skills on app updates, including locally edited copies', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-skill-seed-'));
    const bundled = join(root, 'bundled');
    const target = join(root, 'installed');
    try {
      writeSkill(bundled, 'alpha', 'bundled alpha v1');
      writeSkill(bundled, 'beta', 'bundled beta v1');
      seedSystemSkills({ bundledRoot: bundled, targetDir: target, appVersion: '1' });
      writeFileSync(join(target, 'beta', 'SKILL.md'), 'local beta edit');
      writeSkill(bundled, 'alpha', 'bundled alpha v2');
      writeSkill(bundled, 'beta', 'bundled beta v2');

      const updated = seedSystemSkills({
        bundledRoot: bundled,
        targetDir: target,
        appVersion: '2',
      });
      expect(updated.synced.sort()).toEqual(['alpha', 'beta']);
      expect(updated.drifted).toEqual([]);
      expect(readFileSync(join(target, 'alpha', 'SKILL.md'), 'utf8')).toContain('bundled alpha v2');
      expect(readFileSync(join(target, 'beta', 'SKILL.md'), 'utf8')).toContain('bundled beta v2');
      const marker = readSeedMarker(target);
      expect(marker !== undefined && systemSkillUpdateAvailable(target, marker, 'alpha')).toBe(
        false,
      );
      expect(marker !== undefined && systemSkillUpdateAvailable(target, marker, 'beta')).toBe(
        false,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('removes skills that are no longer bundled', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-skill-seed-'));
    const bundled = join(root, 'bundled');
    const target = join(root, 'installed');
    try {
      writeSkill(bundled, 'alpha', 'bundled alpha');
      writeSkill(bundled, 'beta', 'bundled beta');
      seedSystemSkills({ bundledRoot: bundled, targetDir: target, appVersion: '1' });
      rmSync(join(bundled, 'skills', 'beta'), { recursive: true, force: true });

      const next = seedSystemSkills({ bundledRoot: bundled, targetDir: target, appVersion: '2' });
      expect(next.removed).toEqual(['beta']);
      expect(readSeedMarker(target)?.skills.beta).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
