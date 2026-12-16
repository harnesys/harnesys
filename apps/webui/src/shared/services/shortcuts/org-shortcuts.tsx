import { useStudioNavigation } from '@/shared/config/navigation';
import { useShortcut } from './use-shortcut';

export function OrgShortcuts() {
  const { openSettings } = useStudioNavigation();
  useShortcut('settings.open', () => {
    openSettings();
  });
  return null;
}
