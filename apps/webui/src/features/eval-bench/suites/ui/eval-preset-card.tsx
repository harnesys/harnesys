import type { EvalPresetView } from '@harnesys/contracts';
import { CopyPlusIcon } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/shared/ui/card';
import { shortHash } from '../../lab/model/lab-patch';
import { EvalLabSuitePreview } from '../../lab/ui/eval-lab-suite-preview';

export function EvalPresetCard({
  preset,
  onFork,
}: {
  preset: EvalPresetView;
  onFork: (preset: EvalPresetView) => void;
}) {
  return (
    <Card data-testid={`eval-preset-card-${preset.key}`} className="h-full">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{preset.name}</CardTitle>
          <Badge variant="outline" className="font-mono">
            {preset.key}
          </Badge>
          <Badge variant="outline">v{preset.version}</Badge>
          <Badge variant="outline" className="text-muted-foreground">
            bundled · read-only
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex-1">
        <EvalLabSuitePreview definition={preset.definition} sourceLabel="bundled preset" />
      </CardContent>
      <CardFooter className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-muted-foreground text-xs" title={preset.hash}>
          {shortHash(preset.hash)}
        </span>
        <Button type="button" size="sm" onClick={() => onFork(preset)}>
          <CopyPlusIcon />
          Fork to custom
        </Button>
      </CardFooter>
    </Card>
  );
}
