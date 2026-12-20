import { describe, expect, test } from 'bun:test';
import { messageActionsVisibilityClass } from './message-actions-visibility';

describe('messageActionsVisibilityClass', () => {
  test('always keeps the message action toolbar dimmed until the message is hovered', () => {
    const className = messageActionsVisibilityClass(true);
    expect(className).toContain('opacity-40');
    expect(className).not.toContain('opacity-0');
    expect(className).toContain('group-hover/message:opacity-100');
    expect(className).toContain('group-focus-within/message:opacity-100');
    expect(className).toContain('max-md:opacity-100');
  });

  test('hover hides the toolbar until the message is hovered or focused', () => {
    const className = messageActionsVisibilityClass(false);
    expect(className).toContain('opacity-0');
    expect(className).toContain('group-hover/message:opacity-100');
    expect(className).toContain('group-focus-within/message:opacity-100');
    expect(className).toContain('max-md:opacity-100');
  });
});
