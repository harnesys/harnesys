import { XIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { Button } from '@/shared/ui/button';
import type { TourStep } from '../model/tour-steps';

export function ProductTourCard({
  cardRef,
  step,
  stepIndex,
  total,
  isFirst,
  isLast,
  centered,
  position,
  visible,
  onClose,
  onBack,
  onNext,
}: {
  cardRef: RefObject<HTMLDivElement | null>;
  step: TourStep;
  stepIndex: number;
  total: number;
  isFirst: boolean;
  isLast: boolean;
  centered: boolean;
  position: { left: number; top: number };
  visible: boolean;
  onClose: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const Icon = step.icon;
  const titleId = `product-tour-title-${step.id}`;
  const progress = ((stepIndex + 1) / total) * 100;
  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="product-tour-card"
      data-testid="product-tour-card"
      data-centered={centered}
      style={{
        left: position.left,
        top: position.top,
        visibility: visible ? 'visible' : 'hidden',
      }}
    >
      <div className="flex items-start gap-3">
        <span className="product-tour-icon" aria-hidden="true">
          <Icon />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10px] text-live uppercase tracking-[0.16em]">
            {step.eyebrow}
          </p>
          <h2
            id={titleId}
            className="mt-1 font-semibold text-base text-foreground tracking-[-0.02em]"
          >
            {step.title}
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Close tour"
          title="Close tour (Esc)"
          data-testid="product-tour-close"
          className="-mt-1 -mr-1 shrink-0 text-muted-foreground"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>

      <p className="mt-3 text-muted-foreground text-sm leading-relaxed">{step.body}</p>

      <div className="mt-4 flex items-center gap-2">
        <div className="product-tour-progress flex-1" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
          {stepIndex + 1}/{total}
        </span>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          data-testid="product-tour-skip"
          onClick={onClose}
        >
          Skip tour
        </Button>
        <div className="flex items-center gap-1.5">
          {!isFirst ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="product-tour-back"
              onClick={onBack}
            >
              Back
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            data-testid="product-tour-next"
            className="min-w-[76px]"
            onClick={onNext}
          >
            {step.primaryLabel ?? (isLast ? 'Done' : 'Next')}
          </Button>
        </div>
      </div>
    </div>
  );
}
