import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { EulaGate } from '@/app/eula-gate';
import { QueryProvider } from '@/app/query-provider';
import { SessionGate } from '@/app/session-gate';
import { AppUpdateCheck } from '@/features/app-update/app-update-check';
import { PwaToaster } from '@/features/pwa';
import { OrgProvider } from '@/features/switch-org/org-context';
import { ShortcutsProvider } from '@/shared/services/shortcuts';
import { ThemeProvider } from '@/shared/ui/theme-provider';
import { Toaster } from '@/shared/ui/toast';
import { WindowControls } from '@/shared/ui/window-controls';

export function Providers({
  children,
  windowKind = 'main',
}: {
  children: ReactNode;
  windowKind?: 'main' | 'assistant';
}) {
  useEffect(() => {
    const suppressNativeContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };
    document.addEventListener('contextmenu', suppressNativeContextMenu);
    return () => document.removeEventListener('contextmenu', suppressNativeContextMenu);
  }, []);
  return (
    <ShortcutsProvider>
      <ThemeProvider defaultTheme="dark">
        <div className="desktop-titlebar" data-window-drag-region="" aria-hidden="true" />
        <WindowControls />
        <QueryProvider>
          <EulaGate>
            <SessionGate>
              <OrgProvider>
                <Toaster>
                  {children}
                  {windowKind === 'main' ? (
                    <>
                      <AppUpdateCheck />
                      <PwaToaster />
                    </>
                  ) : null}
                </Toaster>
              </OrgProvider>
            </SessionGate>
          </EulaGate>
        </QueryProvider>
      </ThemeProvider>
    </ShortcutsProvider>
  );
}
