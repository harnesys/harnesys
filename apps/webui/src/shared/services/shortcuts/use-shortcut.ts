import { useEffect, useRef } from 'react';
import { getShortcutDefinition, type ShortcutId } from '@/shared/config/shortcuts';
import { type ShortcutHandler, type ShortcutRegistration, useShortcutsStore } from './registry';

export interface UseShortcutOptions {
  enabled?: boolean;
  allowInEditable?: boolean;
  allowInModal?: boolean;
  allowRepeat?: boolean;
  preventDefault?: boolean;
}

export function useShortcut(
  id: ShortcutId,
  handler: ShortcutHandler,
  options: UseShortcutOptions = {},
): void {
  const definition = getShortcutDefinition(id);
  const enabled = options.enabled ?? true;
  const allowInEditable = options.allowInEditable ?? definition.allowInEditable ?? false;
  const allowInModal = options.allowInModal ?? definition.allowInModal ?? false;
  const allowRepeat = options.allowRepeat ?? definition.allowRepeat ?? false;
  const preventDefault = options.preventDefault ?? true;
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const addRegistration = useShortcutsStore((state) => state.addRegistration);
  const removeRegistration = useShortcutsStore((state) => state.removeRegistration);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const registration: ShortcutRegistration = {
      id,
      allowInEditable,
      allowInModal,
      allowRepeat,
      preventDefault,
      handler: (event) => handlerRef.current(event),
    };
    addRegistration(registration);
    return () => {
      removeRegistration(registration);
    };
  }, [
    id,
    enabled,
    allowInEditable,
    allowInModal,
    allowRepeat,
    preventDefault,
    addRegistration,
    removeRegistration,
  ]);
}
