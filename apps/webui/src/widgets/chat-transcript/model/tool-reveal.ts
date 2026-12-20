export const TOOL_HOVER_REVEAL_CLASS =
  'grid grid-rows-[0fr] transition-[grid-template-rows] duration-150 ease-out group-focus-within/message:grid-rows-[1fr] group-hover/message:grid-rows-[1fr] max-md:grid-rows-[1fr] [@media(hover:none)]:grid-rows-[1fr]';

export function toolRevealClassName(alwaysShowTools: boolean): string | undefined {
  return alwaysShowTools ? undefined : TOOL_HOVER_REVEAL_CLASS;
}
