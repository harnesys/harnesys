export type ToolDisplayMode = 'hidden' | 'preview' | 'more';
export const TOOL_DISPLAY_MODES: readonly ToolDisplayMode[] = ['hidden', 'preview', 'more'];
export const TOOL_DISPLAY_LABELS: Record<ToolDisplayMode, string> = {
  hidden: 'Hidden',
  preview: 'Preview',
  more: 'More',
};
export const DEFAULT_TOOL_DISPLAY_MODE: ToolDisplayMode = 'preview';
export type ToolDisplayRules = Record<string, ToolDisplayMode>;
export function isToolDisplayMode(value: unknown): value is ToolDisplayMode {
  return typeof value === 'string' && (TOOL_DISPLAY_MODES as readonly string[]).includes(value);
}
export function toolDisplayModeOf(rules: ToolDisplayRules, toolName: string): ToolDisplayMode {
  return rules[toolName] ?? DEFAULT_TOOL_DISPLAY_MODE;
}
export function normalizeToolDisplayRules(raw: unknown): ToolDisplayRules {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const rules: ToolDisplayRules = {};
  for (const [rawName, rawMode] of Object.entries(raw as Record<string, unknown>)) {
    const name = rawName.trim();
    if (name.length > 0 && isToolDisplayMode(rawMode)) {
      rules[name] = rawMode;
    }
  }
  return rules;
}
