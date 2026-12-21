import { hiddenPromptBlock } from '@harnesys/studio-shared';

export const AVATAR_ANECDOTE_CLICK_TARGET = 10;

const ANECDOTE_PROMPTS = {
  en: 'Tell me a short, witty, funny anecdote or joke. Reply with only the anecdote, without preamble or commentary.',
  ru: 'Расскажи короткий остроумный и смешной анекдот. Ответь только самим анекдотом, без вступления и комментариев.',
} as const;

export interface AvatarAnecdoteClick {
  count: number;
  triggered: boolean;
}

export function advanceAvatarAnecdoteClick(count: number): AvatarAnecdoteClick {
  const next = count + 1;
  if (next >= AVATAR_ANECDOTE_CLICK_TARGET) {
    return { count: 0, triggered: true };
  }
  return { count: next, triggered: false };
}

export function anecdotePromptForLocale(locale: string | undefined): string {
  const normalized = (locale ?? '').toLowerCase();
  return normalized.startsWith('ru') ? ANECDOTE_PROMPTS.ru : ANECDOTE_PROMPTS.en;
}

export function browserAnecdotePrompt(): string {
  const locale = typeof navigator === 'undefined' ? undefined : navigator.language;
  return hiddenPromptBlock(anecdotePromptForLocale(locale));
}
