import { useId } from 'react';
import { cn } from '@/shared/lib/utils';
import { ICON_SIZE_CLASSES, type IconSize } from './sizes';

// Closed: single solid macOS-like silhouette with a tall rounded tab.
const CLOSED_PATH =
  'M3.4 6.85 C3.4 5.55 4.44 4.5 5.74 4.5 H9 C9.72 4.5 10.4 4.78 10.9 5.28 L11.5 5.88 C11.9 6.28 12.45 6.5 13.02 6.5 H18.26 C19.56 6.5 20.6 7.55 20.6 8.85 V17.35 C20.6 18.65 19.56 19.7 18.26 19.7 H5.74 C4.44 19.7 3.4 18.65 3.4 17.35 Z';

// Open: back panel with tab, dark hollow mouth, front flap tilted forward.
const OPEN_FRONT_PATH =
  'M4.55 9.35 H19.45 C20.67 9.35 21.55 10.42 21.34 11.62 L20.46 17.15 C20.26 18.42 19.13 19.42 17.84 19.42 H6.16 C4.87 19.42 3.74 18.42 3.54 17.15 L2.66 11.62 C2.45 10.42 3.33 9.35 4.55 9.35 Z';
const OPEN_HOLLOW_PATH =
  'M6.15 6.95 H17.85 C18.7 6.95 19.3 7.55 19.3 8.4 V10.75 H4.7 V8.4 C4.7 7.55 5.3 6.95 6.15 6.95 Z';

export function FolderTypeIcon({
  open = false,
  className,
  size = 'sm',
}: {
  open?: boolean;
  className?: string;
  size?: IconSize;
}) {
  const uid = useId().replaceAll(':', '');
  const bodyId = `folder-type-icon-body-${uid}`;
  const backId = `folder-type-icon-back-${uid}`;
  const frontId = `folder-type-icon-front-${uid}`;
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('shrink-0', ICON_SIZE_CLASSES[size], className)}
      role="img"
      aria-label={open ? 'Open folder' : 'Folder'}
    >
      <defs>
        <linearGradient id={bodyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--folder-top, #c29d62)' }} />
          <stop offset="0.55" style={{ stopColor: 'var(--folder-mid, #a98248)' }} />
          <stop offset="1" style={{ stopColor: 'var(--folder-bottom, #8d6c3b)' }} />
        </linearGradient>
        <linearGradient id={backId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--folder-back-top, #846d4a)' }} />
          <stop offset="1" style={{ stopColor: 'var(--folder-back-bottom, #625033)' }} />
        </linearGradient>
        <linearGradient id={frontId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--folder-front-top, #c5a065)' }} />
          <stop offset="0.6" style={{ stopColor: 'var(--folder-front-mid, #aa8349)' }} />
          <stop offset="1" style={{ stopColor: 'var(--folder-front-bottom, #8e6d3c)' }} />
        </linearGradient>
      </defs>
      {open ? (
        <>
          <path d={CLOSED_PATH} fill={`url(#${backId})`} />
          <path
            d={OPEN_HOLLOW_PATH}
            style={{ fill: 'var(--folder-hollow, #221808)' }}
            opacity="0.6"
          />
          <path d={OPEN_FRONT_PATH} fill={`url(#${frontId})`} />
        </>
      ) : (
        <>
          <path d={CLOSED_PATH} fill={`url(#${bodyId})`} />
          <path
            d={CLOSED_PATH}
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.16"
            strokeWidth="0.5"
          />
        </>
      )}
    </svg>
  );
}
