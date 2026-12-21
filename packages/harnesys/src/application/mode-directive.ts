import type { AgentModePrompt } from '../domain/agent-definition.ts';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Renders the active mode instructions as the tagged user message understood by
 * the runtime and the chat transcript directive parser.
 */
export function formatModeDirective(mode: AgentModePrompt | undefined): string {
  if (mode === undefined || mode.instructions.trim().length === 0) {
    return '';
  }
  return [
    `<mode id="${escapeXml(mode.id)}" name="${escapeXml(mode.name)}">`,
    '<instructions>',
    escapeXml(mode.instructions),
    '</instructions>',
    '</mode>',
  ].join('\n');
}
