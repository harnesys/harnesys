const MESSAGE_ACTIONS_REVEAL_CLASS =
  'transition-opacity duration-150 group-focus-within/message:opacity-100 group-hover/message:opacity-100 max-md:opacity-100';

export const MESSAGE_ACTIONS_ALWAYS_CLASS = `opacity-40 ${MESSAGE_ACTIONS_REVEAL_CLASS}`;
export const MESSAGE_ACTIONS_HOVER_CLASS = `opacity-0 ${MESSAGE_ACTIONS_REVEAL_CLASS}`;

export function messageActionsVisibilityClass(alwaysShow: boolean): string {
  return alwaysShow ? MESSAGE_ACTIONS_ALWAYS_CLASS : MESSAGE_ACTIONS_HOVER_CLASS;
}
