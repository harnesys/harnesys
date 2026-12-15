import { useState } from 'react';
import { EditorCommandPalette } from './editor-command-palette';
import { EditorContextMenu } from './editor-context-menu';
import type { EditorCommandPaletteTrigger, EditorContextMenuTrigger } from './monaco-editor-menu';

export function useEditorMenus() {
  const [contextMenuRequest, setContextMenuRequest] = useState<EditorContextMenuTrigger | null>(
    null,
  );
  const [paletteRequest, setPaletteRequest] = useState<EditorCommandPaletteTrigger | null>(null);
  const openPalette = (trigger: EditorCommandPaletteTrigger) => {
    setContextMenuRequest(null);
    setPaletteRequest(trigger);
  };
  const overlays = (
    <>
      <EditorContextMenu
        request={contextMenuRequest}
        onClose={() => {
          setContextMenuRequest(null);
        }}
        onCommandPalette={openPalette}
      />
      <EditorCommandPalette
        request={paletteRequest}
        onClose={() => {
          setPaletteRequest(null);
        }}
      />
    </>
  );
  return {
    onContextMenu: setContextMenuRequest,
    onCommandPalette: openPalette,
    isOpen: contextMenuRequest !== null || paletteRequest !== null,
    overlays,
  };
}
