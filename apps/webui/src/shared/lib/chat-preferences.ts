import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  normalizeToolDisplayRules,
  type ToolDisplayMode,
  type ToolDisplayRules,
} from './tool-display';

export {
  DEFAULT_TOOL_DISPLAY_MODE,
  isToolDisplayMode,
  TOOL_DISPLAY_LABELS,
  TOOL_DISPLAY_MODES,
  type ToolDisplayMode,
  type ToolDisplayRules,
  toolDisplayModeOf,
} from './tool-display';
export const CHAT_FONT_SIZES = ['small', 'medium', 'large', 'xl'] as const;
export type ChatFontSize = (typeof CHAT_FONT_SIZES)[number];
export const DEFAULT_CHAT_FONT_SIZE: ChatFontSize = 'medium';
export const CHAT_FONT_SIZE_LABELS: Record<ChatFontSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  xl: 'XL',
};
export const CHAT_PREFERENCES_STORAGE_KEY = 'studio-chat-preferences';
export type FeedDetailMode = 'manual' | 'quiet' | 'full';
export const FEED_DETAIL_MODES: readonly FeedDetailMode[] = ['manual', 'quiet', 'full'];
export const FEED_DETAIL_LABELS: Record<FeedDetailMode, string> = {
  manual: 'Manual',
  quiet: 'Quiet',
  full: 'Full',
};
export const DEFAULT_FEED_DETAIL: FeedDetailMode = 'manual';
export function isChatFontSize(value: string | null): value is ChatFontSize {
  return value !== null && (CHAT_FONT_SIZES as readonly string[]).includes(value);
}
export function isFeedDetailMode(value: string | null): value is FeedDetailMode {
  return value !== null && (FEED_DETAIL_MODES as readonly string[]).includes(value);
}
function applyChatFont(size: ChatFontSize) {
  document.documentElement.dataset.chatFont = size;
}
function readStoredChatFont(): ChatFontSize {
  try {
    const raw = localStorage.getItem(CHAT_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_CHAT_FONT_SIZE;
    }
    const parsed = JSON.parse(raw) as {
      state?: {
        chatFontSize?: string;
      };
    };
    const value = parsed.state?.chatFontSize;
    if (typeof value === 'string' && isChatFontSize(value)) {
      return value;
    }
  } catch {
    return DEFAULT_CHAT_FONT_SIZE;
  }
  return DEFAULT_CHAT_FONT_SIZE;
}
applyChatFont(readStoredChatFont());
export interface ChatPreferences {
  detailedStats: boolean;
  chatFontSize: ChatFontSize;
  feedDetail: FeedDetailMode;
  toolDisplay: ToolDisplayRules;
  alwaysShowMessageActions: boolean;
  setDetailedStats: (enabled: boolean) => void;
  setChatFontSize: (size: ChatFontSize) => void;
  setFeedDetail: (mode: FeedDetailMode) => void;
  setToolDisplayRule: (toolName: string, mode: ToolDisplayMode) => void;
  removeToolDisplayRule: (toolName: string) => void;
  setAlwaysShowMessageActions: (always: boolean) => void;
}
export const useChatPreferences = create<ChatPreferences>()(
  persist(
    (set) => ({
      detailedStats: true,
      chatFontSize: DEFAULT_CHAT_FONT_SIZE,
      feedDetail: DEFAULT_FEED_DETAIL,
      toolDisplay: {},
      alwaysShowMessageActions: true,
      setDetailedStats: (detailedStats) => set({ detailedStats }),
      setChatFontSize: (chatFontSize) => {
        applyChatFont(chatFontSize);
        set({ chatFontSize });
      },
      setFeedDetail: (feedDetail) => set({ feedDetail }),
      setToolDisplayRule: (toolName, mode) => {
        const name = toolName.trim();
        if (name.length === 0) {
          return;
        }
        set((state) => ({
          toolDisplay: { ...state.toolDisplay, [name]: mode },
        }));
      },
      removeToolDisplayRule: (toolName) =>
        set((state) => {
          if (!(toolName in state.toolDisplay)) {
            return state;
          }
          const toolDisplay = { ...state.toolDisplay };
          delete toolDisplay[toolName];
          return { toolDisplay };
        }),
      setAlwaysShowMessageActions: (alwaysShowMessageActions) => set({ alwaysShowMessageActions }),
    }),
    {
      name: CHAT_PREFERENCES_STORAGE_KEY,
      version: 7,
      migrate: (persisted) => {
        const prev = persisted as Record<string, unknown>;
        const storedFeedDetail = isFeedDetailMode(
          typeof prev.feedDetail === 'string' ? prev.feedDetail : null,
        )
          ? prev.feedDetail
          : undefined;
        const state = {
          detailedStats: typeof prev.detailedStats === 'boolean' ? prev.detailedStats : true,
          chatFontSize: isChatFontSize(
            typeof prev.chatFontSize === 'string' ? prev.chatFontSize : null,
          )
            ? (prev.chatFontSize as ChatFontSize)
            : DEFAULT_CHAT_FONT_SIZE,
          feedDetail:
            storedFeedDetail ?? (prev.expandTools === true ? 'full' : DEFAULT_FEED_DETAIL),
          toolDisplay: normalizeToolDisplayRules(prev.toolDisplay),
          alwaysShowMessageActions:
            typeof prev.alwaysShowMessageActions === 'boolean'
              ? prev.alwaysShowMessageActions
              : true,
        };
        return state as ChatPreferences;
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyChatFont(state.chatFontSize);
        }
      },
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === CHAT_PREFERENCES_STORAGE_KEY) {
      void useChatPreferences.persist.rehydrate();
    }
  });
}
