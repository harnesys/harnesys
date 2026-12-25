import { useQuery } from '@tanstack/react-query';
import { UserRoundIcon } from 'lucide-react';
import { ProductTourTrigger } from '@/features/onboarding';
import { currentUserQuery } from '@/shared/api/sessions';
import { useStudioNavigation } from '@/shared/config/navigation';
import { ShortcutsButton } from '@/shared/services/shortcuts';
import { UserAvatar } from '@/shared/ui/user-avatar';
import { AssistantChatToggle } from '@/widgets/assistant-chat';
import { SidebarSectionsConfig, SidebarSectionsVisibility } from '@/widgets/project-sidebar';

const FOOTER_ICON_CLASS = 'size-7 justify-center p-0';

export function RailFooter({
  assistant = false,
  labeled = false,
}: {
  assistant?: boolean;
  labeled?: boolean;
}) {
  return (
    <div
      className="mt-auto flex shrink-0 flex-col items-center gap-1.5 p-0 pb-2"
      data-testid="rail-footer"
    >
      {assistant ? (
        <AssistantChatToggle className={`${FOOTER_ICON_CLASS} text-muted-foreground`} />
      ) : null}
      <ProductTourTrigger className={FOOTER_ICON_CLASS} />
      <SidebarSectionsVisibility className={FOOTER_ICON_CLASS} />
      <SidebarSectionsConfig className={FOOTER_ICON_CLASS} />
      <ShortcutsButton />
      <AccountAvatarButton labeled={labeled} />
    </div>
  );
}

function AccountAvatarButton({ labeled = false }: { labeled?: boolean }) {
  const { openSettings } = useStudioNavigation();
  const { data: me } = useQuery(currentUserQuery());
  const label = me ? `${me.name} · Account` : 'Account';
  const sizeClass = labeled ? 'size-8' : 'size-7';
  return (
    <button
      type="button"
      title={label}
      aria-label="Open account settings"
      data-testid="rail-account"
      onClick={() => openSettings('account')}
      className={`flex ${sizeClass} shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring`}
    >
      {me ? (
        <UserAvatar
          name={me.name}
          seed={me.userId}
          src={me.avatar}
          color={me.color}
          size="md"
          className={sizeClass}
        />
      ) : (
        <UserRoundIcon className="size-4" />
      )}
    </button>
  );
}
