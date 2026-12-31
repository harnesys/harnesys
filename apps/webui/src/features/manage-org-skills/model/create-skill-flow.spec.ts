import { describe, expect, test } from 'bun:test';
import { createSkillPrompt } from './create-skill-flow';

describe('createSkillPrompt', () => {
  test('asks for reflection, dedupe and organization skill creation', () => {
    const prompt = createSkillPrompt();
    expect(prompt).toContain('most recent successfully completed task');
    expect(prompt).toContain('Reflect before writing');
    expect(prompt).toContain('action "list"');
    expect(prompt).toContain('action "propose_update"');
    expect(prompt).toContain('action "create"');
    expect(prompt).toContain('default organization scope');
  });
});
