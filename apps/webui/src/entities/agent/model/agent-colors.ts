export const AGENT_COLOR_TEXT_CLASSES: Record<string, string> = {
  red: 'text-red-600 dark:text-red-400',
  orange: 'text-orange-600 dark:text-orange-400',
  yellow: 'text-yellow-600 dark:text-yellow-400',
  green: 'text-green-600 dark:text-green-400',
  blue: 'text-blue-600 dark:text-blue-400',
  purple: 'text-purple-600 dark:text-purple-400',
  magenta: 'text-fuchsia-600 dark:text-fuchsia-400',
  cyan: 'text-cyan-600 dark:text-cyan-400',
  pink: 'text-pink-600 dark:text-pink-400',
};
const NEUTRAL_TEXT_CLASS = 'text-muted-foreground';
export const AGENT_COLOR_TINT_CLASSES: Record<string, string> = {
  red: `bg-red-500/12 ${AGENT_COLOR_TEXT_CLASSES.red}`,
  orange: `bg-orange-500/12 ${AGENT_COLOR_TEXT_CLASSES.orange}`,
  yellow: `bg-yellow-500/12 ${AGENT_COLOR_TEXT_CLASSES.yellow}`,
  green: `bg-green-500/12 ${AGENT_COLOR_TEXT_CLASSES.green}`,
  blue: `bg-blue-500/12 ${AGENT_COLOR_TEXT_CLASSES.blue}`,
  purple: `bg-purple-500/12 ${AGENT_COLOR_TEXT_CLASSES.purple}`,
  magenta: `bg-fuchsia-500/12 ${AGENT_COLOR_TEXT_CLASSES.magenta}`,
  cyan: `bg-cyan-500/12 ${AGENT_COLOR_TEXT_CLASSES.cyan}`,
  pink: `bg-pink-500/12 ${AGENT_COLOR_TEXT_CLASSES.pink}`,
};
const NEUTRAL_TINT_CLASS = 'bg-[color-mix(in_oklab,var(--live)_10%,transparent)]';
export function agentColorTintClass(color: string | null): string {
  if (color === null) {
    return NEUTRAL_TINT_CLASS;
  }
  return AGENT_COLOR_TINT_CLASSES[color] ?? NEUTRAL_TINT_CLASS;
}
export function agentColorTextClass(color: string | null): string {
  if (color === null) {
    return NEUTRAL_TEXT_CLASS;
  }
  return AGENT_COLOR_TEXT_CLASSES[color] ?? NEUTRAL_TEXT_CLASS;
}
