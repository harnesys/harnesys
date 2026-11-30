import { useEffect } from 'react';
import { toast } from '@/shared/ui/toast';
import { readInstallDismissed } from '../model/pwa';
import { usePwaStore } from '../model/pwa.store';

const INSTALL_TOAST_ID = 'pwa-install';
const UPDATE_TOAST_ID = 'pwa-update';

let installToastShown = false;

export function PwaToaster() {
  const installEvent = usePwaStore((state) => state.installEvent);
  const installed = usePwaStore((state) => state.installed);
  const updateStatus = usePwaStore((state) => state.updateStatus);

  useEffect(() => {
    if (installed) {
      toast.close(INSTALL_TOAST_ID);
    }
  }, [installed]);

  useEffect(() => {
    if (!installEvent || installToastShown || readInstallDismissed()) {
      return;
    }
    installToastShown = true;
    toast.add({
      id: INSTALL_TOAST_ID,
      title: 'Install Harnesys',
      description: 'Open the desk full screen from your home screen.',
      timeout: 0,
      onClose: () => usePwaStore.getState().dismissInstall(),
      actionProps: {
        children: 'Install',
        onClick: () => void usePwaStore.getState().install(),
      },
    });
  }, [installEvent]);

  useEffect(() => {
    if (updateStatus !== 'available') {
      return;
    }
    toast.add({
      id: UPDATE_TOAST_ID,
      title: 'New version is ready',
      description: 'Reload to apply the update.',
      timeout: 0,
      actionProps: {
        children: 'Reload',
        onClick: () => usePwaStore.getState().applyUpdate(),
      },
    });
  }, [updateStatus]);

  return null;
}
