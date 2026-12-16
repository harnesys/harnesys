import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { EulaGate } from '@/app/eula-gate';
import { QueryProvider } from '@/app/query-provider';
import { SessionGate } from '@/app/session-gate';
import { AppUpdateCheck } from '@/features/app-update/app-update-check';
import { PwaToaster } from '@/features/pwa';
import { OrgProvider } from '@/features/switch-org/org-context';
import { enableSystemNotifications } from '@/shared/lib/system-notification';
import { ShortcutsProvider } from '@/shared/services/shortcuts';
import { ThemeProvider } from '@/shared/ui/theme-provider';
import { Toaster } from '@/shared/ui/toast';

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    enableSystemNotifications();
  }, []);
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
        <QueryProvider>
          <EulaGate>
            <SessionGate>
              <OrgProvider>
                <Toaster>
                  {children}
                  <AppUpdateCheck />
                  <PwaToaster />
                </Toaster>
              </OrgProvider>
            </SessionGate>
          </EulaGate>
        </QueryProvider>
      </ThemeProvider>
    </ShortcutsProvider>
  );
}
