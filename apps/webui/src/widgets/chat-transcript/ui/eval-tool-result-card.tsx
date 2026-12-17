import { ExternalLinkIcon, FlaskConicalIcon } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/shared/ui/badge';
import { buttonVariants } from '@/shared/ui/button';
import type { EvalToolLink } from '../model/tool-eval-link';

export function EvalToolResultCard({ links }: { links: EvalToolLink[] }) {
  if (links.length === 0) {
    return null;
  }
  return (
    <div
      className="mb-1.5 flex flex-col gap-1.5 rounded-lg border border-live/25 bg-live/5 p-2"
      data-testid="eval-tool-result-card"
    >
      <div className="flex items-center gap-1.5 font-medium text-[11px] text-muted-foreground">
        <FlaskConicalIcon className="size-3.5 shrink-0 text-live" />
        Eval experiment
      </div>
      {links.map((link) => (
        <div key={`${link.benchId}:${link.href}`} className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs">{link.title ?? 'Experiment'}</span>
          {link.status ? (
            <Badge variant="outline" className="text-[10px]">
              {link.status}
            </Badge>
          ) : null}
          <Link
            to={link.href}
            className={buttonVariants({ variant: 'outline', size: 'xs' })}
            data-testid="eval-tool-open-experiment"
          >
            <ExternalLinkIcon />
            Open experiment
          </Link>
        </div>
      ))}
    </div>
  );
}
