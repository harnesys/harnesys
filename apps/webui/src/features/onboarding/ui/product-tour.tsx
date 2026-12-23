import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStudioLocation } from '@/shared/config/location';
import {
  type Box,
  boxesEqual,
  type CardSize,
  computeCardPosition,
  findTarget,
  prefersReducedMotion,
  targetBox,
  type Viewport,
} from '../model/tour-geometry';
import { TOUR_STEPS } from '../model/tour-steps';
import { completeTour, hasCompletedTour } from '../model/tour-storage';
import { useProductTourStore } from '../model/tour-store';
import './product-tour.css';
import { ProductTourCard } from './product-tour-card';

function initialViewport(): Viewport {
  return {
    width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    height: typeof window === 'undefined' ? 800 : window.innerHeight,
  };
}

export function ProductTour() {
  const { orgId, focus } = useStudioLocation();
  const atDesk = focus.kind === 'none';
  const active = useProductTourStore((state) => state.active);
  const storeOrgId = useProductTourStore((state) => state.orgId);
  const session = useProductTourStore((state) => state.session);
  const stepIndex = useProductTourStore((state) => state.stepIndex);
  const setStep = useProductTourStore((state) => state.setStep);
  const closeTour = useProductTourStore((state) => state.close);
  const startTour = useProductTourStore((state) => state.start);

  const [box, setBox] = useState<Box | null>(null);
  const [cardSize, setCardSize] = useState<CardSize>({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<Viewport>(initialViewport);

  const cardRef = useRef<HTMLDivElement>(null);
  const lastBoxRef = useRef<Box | null>(null);
  const step = TOUR_STEPS[Math.min(stepIndex, TOUR_STEPS.length - 1)] ?? TOUR_STEPS[0];
  const isLast = stepIndex >= TOUR_STEPS.length - 1;
  const isFirst = stepIndex === 0;

  const finish = useCallback(() => {
    if (orgId) {
      completeTour(orgId);
    }
    closeTour();
  }, [closeTour, orgId]);

  // Auto-start the tour once per organization on the desk landing after the
  // shell has settled. Deep links to a specific tab do not interrupt the user.
  useEffect(() => {
    if (!orgId || !atDesk || hasCompletedTour(orgId)) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!useProductTourStore.getState().active) {
        startTour(orgId);
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [atDesk, orgId, startTour]);

  // If the user switches organizations while the tour is open, close it.
  useEffect(() => {
    if (active && storeOrgId && orgId && storeOrgId !== orgId) {
      closeTour();
    }
  }, [active, closeTour, orgId, storeOrgId]);

  // Track the viewport for placement.
  useEffect(() => {
    if (!active) {
      return;
    }
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [active]);

  // Track the highlighted element every frame so scrolling and layout changes
  // keep the spotlight glued to its target.
  useEffect(() => {
    if (!active) {
      return;
    }
    lastBoxRef.current = null;
    let frame = 0;
    let cancelled = false;
    const update = () => {
      if (cancelled) {
        return;
      }
      const element = findTarget(step);
      let next: Box | null = null;
      if (element) {
        next = targetBox(element, { width: window.innerWidth, height: window.innerHeight });
      }
      if (!boxesEqual(lastBoxRef.current, next)) {
        lastBoxRef.current = next;
        setBox(next);
      }
      frame = window.requestAnimationFrame(update);
    };
    update();
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [active, step]);

  // On a new step, bring an off-screen target into view.
  useEffect(() => {
    if (!active) {
      return;
    }
    const element = findTarget(step);
    if (!element) {
      return;
    }
    const raw = element.getBoundingClientRect();
    const offscreen =
      raw.top < 0 ||
      raw.left < 0 ||
      raw.bottom > window.innerHeight ||
      raw.right > window.innerWidth;
    if (offscreen) {
      element.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }, [active, step]);

  // Measure the card so placement can avoid clipping.
  useLayoutEffect(() => {
    if (!active || !step.id) {
      return;
    }
    const card = cardRef.current;
    if (!card) {
      return;
    }
    const measure = () => {
      const next = { width: card.offsetWidth, height: card.offsetHeight };
      setCardSize((previous) =>
        previous.width === next.width && previous.height === next.height ? previous : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [active, step.id]);

  // Focus the dialog on each step and restore focus when the tour closes.
  useEffect(() => {
    if (!active) {
      return;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active]);

  useEffect(() => {
    if (!active || !step.id) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      cardRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, step.id]);

  const goNext = useCallback(() => {
    if (stepIndex >= TOUR_STEPS.length - 1) {
      finish();
      return;
    }
    setStep(stepIndex + 1);
  }, [finish, setStep, stepIndex]);

  const goPrevious = useCallback(() => {
    setStep(Math.max(0, stepIndex - 1));
  }, [setStep, stepIndex]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrevious();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, finish, goNext, goPrevious]);

  const cardPosition = useMemo(
    () => computeCardPosition({ box, card: cardSize, viewport, step }),
    [box, cardSize, step, viewport],
  );

  if (!active || typeof document === 'undefined') {
    return null;
  }
  const centered = box === null;
  const measured = cardSize.width > 0 && cardSize.height > 0;

  return createPortal(
    <div
      className="product-tour-root"
      data-testid="product-tour"
      data-step={step.id}
      data-step-index={stepIndex}
    >
      <div className="product-tour-backdrop" data-visible={centered} aria-hidden="true" />
      <div
        className="product-tour-blocker"
        aria-hidden="true"
        onPointerDown={(event) => event.preventDefault()}
      />
      {box ? (
        <div
          className="product-tour-spotlight"
          data-testid="product-tour-spotlight"
          data-target-largest={
            box.width > viewport.width * 0.6 && box.height > viewport.height * 0.6
          }
          aria-hidden="true"
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        />
      ) : null}
      <ProductTourCard
        key={`${session}:${step.id}`}
        cardRef={cardRef}
        step={step}
        stepIndex={stepIndex}
        total={TOUR_STEPS.length}
        isFirst={isFirst}
        isLast={isLast}
        centered={centered}
        position={cardPosition}
        visible={measured}
        onClose={finish}
        onBack={goPrevious}
        onNext={goNext}
      />
    </div>,
    document.body,
  );
}
