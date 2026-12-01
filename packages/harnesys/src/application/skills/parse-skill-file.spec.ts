import { describe, expect, test } from 'bun:test';
import { InvalidSkillFileError, parseSkillFile } from './parse-skill-file.ts';

function skillFile(frontmatter: string): string {
  return `---\n${frontmatter}\n---\nBody`;
}

describe('parseSkillFile', () => {
  test('reads the disable-model-invocation flag', () => {
    const doc = parseSkillFile(
      skillFile('name: manual\ndescription: only on request\ndisable-model-invocation: true'),
      'manual/SKILL.md',
    );
    expect(doc.disableModelInvocation).toBe(true);
  });

  test('omits the flag when it is false or absent', () => {
    const doc = parseSkillFile(
      skillFile('name: auto\ndescription: normal\ndisable-model-invocation: false'),
      'auto/SKILL.md',
    );
    expect(doc.disableModelInvocation).toBeUndefined();
  });

  test('rejects a non-boolean flag instead of ignoring it', () => {
    expect(() =>
      parseSkillFile(
        skillFile('name: broken\ndescription: bad flag\ndisable-model-invocation: "yes"'),
        'broken/SKILL.md',
      ),
    ).toThrow(InvalidSkillFileError);
  });
});
