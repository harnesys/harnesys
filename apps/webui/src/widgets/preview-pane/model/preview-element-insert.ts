import {
  formatElementContext,
  type PreviewElementInfo,
  previewElementChipLabel,
} from './preview-bridge';
import { stripPreviewThemeFromUrl } from './preview-navigation';

export interface PreviewElementInsertPayload {
  type: 'preview-element';
  label: string;
  context: string;
  href: string;
}

export function previewElementInsertPayload(
  element: PreviewElementInfo,
  currentPageUrl: string,
): PreviewElementInsertPayload {
  const pageUrl = stripPreviewThemeFromUrl(element.url) || stripPreviewThemeFromUrl(currentPageUrl);
  return {
    type: 'preview-element',
    label: previewElementChipLabel(element),
    context: formatElementContext(element, pageUrl),
    href: pageUrl || element.selector,
  };
}

export function previewInsertTargetName(
  agentName: string | null,
  threadTitle: string | null,
): string | null {
  return agentName && threadTitle ? `${agentName} · ${threadTitle}` : null;
}
