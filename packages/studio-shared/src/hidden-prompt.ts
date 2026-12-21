export const HIDDEN_PROMPT_TAG = 'hidden-prompt';

const HIDDEN_PROMPT_RE = new RegExp(
  `<${HIDDEN_PROMPT_TAG}>[\\s\\S]*?</${HIDDEN_PROMPT_TAG}>\\n?`,
  'g',
);

export function hiddenPromptBlock(text: string): string {
  return `<${HIDDEN_PROMPT_TAG}>${text}</${HIDDEN_PROMPT_TAG}>`;
}

export function stripHiddenPrompts(text: string): string {
  return text.replace(HIDDEN_PROMPT_RE, '').replace(/^\n+/, '');
}

export function isHiddenPromptOnly(text: string): boolean {
  let hidden = false;
  const rest = text.replace(HIDDEN_PROMPT_RE, () => {
    hidden = true;
    return '';
  });
  return hidden && rest.trim() === '';
}
