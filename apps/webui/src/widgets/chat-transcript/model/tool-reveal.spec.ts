import { describe, expect, test } from 'bun:test';
import { toolRevealClassName } from './tool-reveal';

describe('toolRevealClassName', () => {
  test('always leaves the tool group expanded without a reveal wrapper', () => {
    expect(toolRevealClassName(true)).toBeUndefined();
  });

  test('hover collapses the tool group until the message is hovered or focused', () => {
    const className = toolRevealClassName(false);
    expect(className).toContain('grid-rows-[0fr]');
    expect(className).toContain('group-hover/message:grid-rows-[1fr]');
    expect(className).toContain('group-focus-within/message:grid-rows-[1fr]');
    expect(className).toContain('max-md:grid-rows-[1fr]');
    expect(className).toContain('[@media(hover:none)]:grid-rows-[1fr]');
  });
});
