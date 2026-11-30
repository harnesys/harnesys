import type { ProviderModelProbeInput, ProviderModelProbeResult } from '@harnesys/studio-shared';
import { ActivityIcon, CheckCircle2Icon, XCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { probeProviderModel } from '@/shared/api/providers';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { isSupportedKind } from '../model/model-fields';
export function ModelProbe({
  orgId,
  providerId,
  kind,
  draft,
}: {
  orgId?: string;
  providerId?: string;
  kind: string;
  draft: () => ProviderModelProbeInput | null;
}) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ProviderModelProbeResult | null>(null);
  if (!isSupportedKind(kind)) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled>
            <ActivityIcon className="size-3.5" />
            Test model
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">Kind {kind} cannot be probed yet</p>
      </div>
    );
  }
  const handleProbe = async () => {
    if (!orgId || !providerId) {
      toast.add({ title: 'Save the provider first' });
      return;
    }
    const input = draft();
    if (!input) {
      toast.add({ title: 'Fill in the model fields first' });
      return;
    }
    setPending(true);
    try {
      const probeResult = await probeProviderModel(orgId, providerId, input);
      setResult(probeResult);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      toast.add({ title: 'Model test failed', description: message });
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={handleProbe}
          className="shrink-0 gap-1.5 text-muted-foreground text-xs hover:text-foreground"
        >
          {pending ? <Spinner className="size-3.5" /> : <ActivityIcon className="size-3.5" />}
          Test model
        </Button>
        {result?.ok ? (
          <span className="flex items-center gap-1.5 text-xs">
            <CheckCircle2Icon className="size-3.5 text-emerald-500" />
            {result.summary}
            <span className="text-muted-foreground">({result.durationMs} ms)</span>
          </span>
        ) : null}
        {result && !result.ok ? (
          <span className="flex items-center gap-1.5 text-xs">
            <XCircleIcon className="size-3.5 text-destructive" />
            {result.summary}
          </span>
        ) : null}
      </div>
      {result?.detail ? (
        <p className="break-words text-muted-foreground text-xs">{result.detail}</p>
      ) : null}
    </div>
  );
}
