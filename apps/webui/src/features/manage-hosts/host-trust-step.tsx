import type { HostKeyEntry } from '@harnesys/contracts';
import { ShieldCheckIcon } from 'lucide-react';
import { RowChip } from '@/shared/ui/capability-rows';
import { Checkbox } from '@/shared/ui/checkbox';

interface HostTrustStepProps {
  hostKeys: HostKeyEntry[];
  trusted: boolean;
  onTrustedChange: (trusted: boolean) => void;
}

export function HostTrustStep({ hostKeys, trusted, onTrustedChange }: HostTrustStepProps) {
  return (
    <div className="flex flex-col gap-4" data-testid="host-trust-step">
      <div className="flex items-start gap-2">
        <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="flex flex-col gap-1">
          <p className="font-medium text-sm">Trust this host key</p>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Compare the fingerprint with your provider console before connecting. This key is stored
            for the connection and checked on every later attempt.
          </p>
        </div>
      </div>

      <ul className="flex flex-col divide-y divide-border/60 rounded-lg border">
        {hostKeys.map((key) => (
          <li key={key.fingerprint} className="flex flex-col gap-1 p-3">
            <div className="flex items-center gap-2">
              <RowChip tone="info">{key.algorithm}</RowChip>
            </div>
            <code
              className="select-all break-all font-mono text-xs"
              data-testid="host-trust-fingerprint"
            >
              {key.fingerprint}
            </code>
            <span className="break-all font-mono text-[11px] text-muted-foreground">
              {key.publicKey}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex items-start gap-2 rounded-lg border p-3">
        <Checkbox
          id="host-trust-checkbox"
          checked={trusted}
          onCheckedChange={(next) => onTrustedChange(next === true)}
          data-testid="host-trust-checkbox"
        />
        <label htmlFor="host-trust-checkbox" className="cursor-pointer text-sm leading-snug">
          I compared the fingerprint and trust this host. I will be asked again if it changes.
        </label>
      </div>
    </div>
  );
}
