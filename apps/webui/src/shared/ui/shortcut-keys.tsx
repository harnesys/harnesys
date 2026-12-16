import { Fragment } from 'react';
import { type ShortcutId, shortcutBindings } from '@/shared/config/shortcuts';
import { detectShortcutPlatform } from '@/shared/lib/keyboard/shortcut';
import { cn } from '@/shared/lib/utils';
import { Kbd, KbdGroup } from '@/shared/ui/kbd';

export function ShortcutKeys({
  shortcutId,
  all = false,
  className,
}: {
  shortcutId: ShortcutId;
  all?: boolean;
  className?: string;
}) {
  const platform = detectShortcutPlatform();
  const bindings = shortcutBindings(shortcutId, platform, all);
  return (
    <KbdGroup className={cn('flex-wrap', className)}>
      {bindings.map((tokens, bindingIndex) => (
        <Fragment key={`${shortcutId}:${bindingIndex}`}>
          {bindingIndex > 0 ? (
            <span className="px-0.5 text-[10px] text-muted-foreground">or</span>
          ) : null}
          <span className="inline-flex items-center gap-0.5">
            {tokens.map((token, tokenIndex) => (
              <Kbd key={`${token}:${tokenIndex}`}>{token}</Kbd>
            ))}
          </span>
        </Fragment>
      ))}
    </KbdGroup>
  );
}
