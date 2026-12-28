import { createRoot } from 'react-dom/client';
import { Providers } from '@/app/providers';
import { AppRouter } from '@/app/router';
import { startPwaRuntime } from '@/features/pwa';
import { isMacDesktopShell, isWindowsDesktopShell } from '@/features/pwa/model/pwa';
import { installDesktopSessionBridge } from '@/shared/api/session';
import { isAssistantDesktopWindow } from '@/shared/lib/desktop-window';
import { preventPinchZoom } from '@/shared/lib/prevent-pinch-zoom';
import { AssistantWindowRoot } from '@/widgets/assistant-window';
import './styles/index.css';

preventPinchZoom();
const assistantWindow = isAssistantDesktopWindow();
startPwaRuntime();

const macDesktop = isMacDesktopShell();
const windowsDesktop = isWindowsDesktopShell();
if (macDesktop) {
  document.documentElement.setAttribute('data-tauri-macos', 'true');
}
if (windowsDesktop) {
  document.documentElement.setAttribute('data-tauri-windows', 'true');
}
document.documentElement.setAttribute('data-window-kind', assistantWindow ? 'assistant' : 'main');
if (macDesktop || windowsDesktop) {
  void import('@/shared/lib/desktop-window-drag').then(({ installDesktopWindowDragRegion }) => {
    installDesktopWindowDragRegion();
  });
}
void installDesktopSessionBridge();

const root = document.getElementById('root');
if (!root) {
  throw new Error('root element missing');
}
createRoot(root).render(
  assistantWindow ? (
    <AssistantWindowRoot />
  ) : (
    <Providers>
      <AppRouter />
    </Providers>
  ),
);
