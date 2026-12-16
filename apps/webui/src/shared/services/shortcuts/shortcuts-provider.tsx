import { type ReactNode, useEffect } from 'react';
import { compileShortcutCatalog, type ShortcutId } from '@/shared/config/shortcuts';
import {
  detectShortcutPlatform,
  isEditableTarget,
  matchShortcut,
  type ShortcutMatcher,
} from '@/shared/lib/keyboard/shortcut';
import { MODAL_SELECTOR } from '@/shared/lib/modal';
import type { ShortcutRegistration } from './registry';
import { useShortcutsStore } from './registry';
import { ShortcutsDialog } from './shortcuts-dialog';
import { useShortcut } from './use-shortcut';

const PLATFORM = detectShortcutPlatform();
const SHORTCUT_MATCHERS = compileShortcutCatalog(PLATFORM);

function isModalOpen(): boolean {
  return document.querySelector(MODAL_SELECTOR) !== null;
}

function matchesEntry(entry: ShortcutRegistration, event: KeyboardEvent): boolean {
  const matchers = SHORTCUT_MATCHERS.get(entry.id);
  if (!matchers) {
    return false;
  }
  return matchers.some((matcher: ShortcutMatcher) => matchShortcut(matcher, event));
}

function matchesShortcut(id: ShortcutId, event: KeyboardEvent): boolean {
  const matchers = SHORTCUT_MATCHERS.get(id);
  if (!matchers) {
    return false;
  }
  return matchers.some((matcher) => matchShortcut(matcher, event));
}

function entryApplies(
  entry: ShortcutRegistration,
  event: KeyboardEvent,
  editable: boolean,
  modal: boolean,
): boolean {
  if (!matchesEntry(entry, event)) {
    return false;
  }
  if (event.repeat && !entry.allowRepeat) {
    return false;
  }
  if (editable && !entry.allowInEditable) {
    return false;
  }
  return !(modal && !entry.allowInModal);
}

function consumeDialogShortcut(event: KeyboardEvent): boolean {
  const state = useShortcutsStore.getState();
  if (!state.dialogOpen) {
    return false;
  }
  if (!isEditableTarget(event.target) && matchesShortcut('shortcuts.open', event)) {
    event.preventDefault();
    state.closeDialog();
  }
  return true;
}

function dispatchRegistered(event: KeyboardEvent): void {
  const editable = isEditableTarget(event.target);
  const modal = isModalOpen();
  let handled = false;
  for (const entry of useShortcutsStore.getState().registrations) {
    if (!entryApplies(entry, event, editable, modal)) {
      continue;
    }
    if (entry.handler(event) !== false && entry.preventDefault) {
      handled = true;
    }
  }
  if (handled) {
    event.preventDefault();
  }
}

function onWindowKeyDown(event: KeyboardEvent): void {
  if (event.isComposing) {
    return;
  }
  if (consumeDialogShortcut(event)) {
    return;
  }
  if (event.defaultPrevented) {
    return;
  }
  dispatchRegistered(event);
}

export function ShortcutsProvider({ children }: { children: ReactNode }) {
  useShortcut('shortcuts.open', () => {
    useShortcutsStore.getState().openDialog();
  });

  useEffect(() => {
    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, []);

  return (
    <>
      {children}
      <ShortcutsDialog />
    </>
  );
}
