import { CopyIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { toast } from '@/shared/ui/toast';

export function copyToClipboard(value: string, title = 'Copied'): void {
  void navigator.clipboard.writeText(value).then(
    () => toast.add({ title }),
    () => toast.add({ title: 'Could not copy to clipboard' }),
  );
}

export function IntegrationSection({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5 px-1">
        <p className="flex items-center gap-1.5 font-medium text-sm">
          <span className="text-muted-foreground [&_svg]:size-3.5">{icon}</span>
          {title}
        </p>
        <p className="text-muted-foreground text-xs leading-4">{description}</p>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

export function CopyField({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <div className="flex items-center gap-1.5">
        <Input
          readOnly
          value={value}
          className="font-mono text-xs"
          aria-label={label}
          data-testid={testId}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label={`Copy ${label}`}
          onClick={() => copyToClipboard(value, `${label} copied`)}
        >
          <CopyIcon />
        </Button>
      </div>
    </div>
  );
}

export function IssuedTokenNotice({
  token,
  title,
  hint,
  onDismiss,
}: {
  token: string;
  title: string;
  hint: string;
  onDismiss: () => void;
}) {
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-status-warn/40 bg-status-warn/10 p-2.5"
      data-testid="issued-token-notice"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-status-warn text-xs">{title}</p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            Copy this token now — it will not be shown again.
          </p>
        </div>
        <Button type="button" size="xs" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          readOnly
          value={token}
          className="font-mono text-xs"
          aria-label="Issued token"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          aria-label="Copy issued token"
          onClick={() => copyToClipboard(token, 'Token copied')}
        >
          <CopyIcon />
        </Button>
      </div>
      <p className="whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

type TokenBadgeVariant = 'secondary' | 'destructive' | 'outline';

export function tokenStatusOf(record: { revokedAt: string | null; expiresAt: string | null }): {
  label: string;
  variant: TokenBadgeVariant;
} {
  if (record.revokedAt) {
    return { label: 'Revoked', variant: 'destructive' };
  }
  if (record.expiresAt && Date.parse(record.expiresAt) <= Date.now()) {
    return { label: 'Expired', variant: 'outline' };
  }
  return { label: 'Active', variant: 'secondary' };
}

export function TokenRow({
  title,
  meta,
  status,
  canRevoke,
  revoking,
  onRevoke,
  testId,
}: {
  title: string;
  meta: string;
  status: { label: string; variant: TokenBadgeVariant };
  canRevoke: boolean;
  revoking: boolean;
  onRevoke: () => void;
  testId?: string;
}) {
  return (
    <div
      className="group/row -mx-2 flex items-start justify-between gap-2 rounded-md px-3 py-2 transition-colors hover:bg-muted/40"
      data-testid={testId}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-sm leading-5">{title}</span>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>
        <p className="text-muted-foreground text-xs leading-4">{meta}</p>
      </div>
      {canRevoke ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={revoking}
          onClick={onRevoke}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2Icon />
          Revoke
        </Button>
      ) : null}
    </div>
  );
}
