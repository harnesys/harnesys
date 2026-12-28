import { defineAddon, type RouteHandler, startAddonProcess } from '@harnesys/sdk';
import { excelToolHandler } from './excel-tool.ts';
import { buildViewerHtml } from './viewer/viewer-html.ts';
import { wordToolHandler } from './word-tool.ts';

const ADDON_ID = 'harnesys.documents';
const ADDON_VERSION = '0.1.0';

const viewerPage: RouteHandler = async () => ({
  status: 200,
  headers: { 'Content-Type': 'text/html; charset=utf-8' },
  body: buildViewerHtml(),
});

export const addon = defineAddon({
  tools: {
    excel: excelToolHandler,
    word: wordToolHandler,
  },
  routes: {
    viewer: viewerPage,
  },
});

if (import.meta.main) {
  await startAddonProcess({
    definition: addon,
    addon: { id: ADDON_ID, version: ADDON_VERSION },
  });
}
