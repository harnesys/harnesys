import type { EvalTrialDiagnosis } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { taxonomyBadgeClass, taxonomyLabel } from '../model/eval-diagnosis-model';

export function EvalDiagnosisView({ diagnosis }: { diagnosis: EvalTrialDiagnosis | null }) {
  if (!diagnosis || diagnosis.taxonomy.length === 0) {
    return <p className="text-muted-foreground text-xs">No diagnosis signals for this trial.</p>;
  }
  return (
    <div className="flex flex-col gap-2" data-testid="eval-diagnosis-view">
      <div className="flex flex-wrap gap-1.5">
        {diagnosis.taxonomy.map((entry) => (
          <Badge key={entry.code} variant="outline" className={taxonomyBadgeClass(entry.code)}>
            {taxonomyLabel(entry.code)}
          </Badge>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        {diagnosis.taxonomy.map((entry) => (
          <div
            key={entry.code}
            className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-1.5"
          >
            <div className="font-medium text-xs">{taxonomyLabel(entry.code)}</div>
            {entry.evidence.length > 0 ? (
              <ul className="mt-1 list-inside list-disc text-muted-foreground text-xs">
                {entry.evidence.map((item) => (
                  <li key={item} className="break-words">
                    {item}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
