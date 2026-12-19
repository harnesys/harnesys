import { createRoot } from 'react-dom/client';
import { Providers } from '@/app/providers';
import { AppRouter } from '@/app/router';
import { startPwaRuntime } from '@/features/pwa';
import { isMacDesktopShell } from '@/features/pwa/model/pwa';
import { preventPinchZoom } from '@/shared/lib/prevent-pinch-zoom';
import './styles/index.css';

preventPinchZoom();
startPwaRuntime();

if (isMacDesktopShell()) {
  document.documentElement.setAttribute('data-tauri-macos', 'true');
  void import('@/shared/lib/mac-window-drag').then(({ installMacWindowDragRegion }) => {
    installMacWindowDragRegion();
  });
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('root element missing');
}
createRoot(root).render(
  <Providers>
    <AppRouter />
  </Providers>,
);
