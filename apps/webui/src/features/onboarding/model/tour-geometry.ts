import type { TourStep } from './tour-steps';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CardSize {
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

const CARD_GAP = 16;
const VIEWPORT_MARGIN = 12;
const SPOTLIGHT_PADDING = 8;
const MOBILE_BREAKPOINT = 640;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function boxesEqual(a: Box | null, b: Box | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

function isElementVisible(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  return element.getClientRects().length > 0;
}

export function findTarget(step: TourStep): HTMLElement | null {
  for (const selector of [step.target, step.fallbackTarget]) {
    if (!selector) {
      continue;
    }
    const element = document.querySelector<HTMLElement>(selector);
    if (element && isElementVisible(element)) {
      return element;
    }
  }
  return null;
}

interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function targetBox(
  element: { getBoundingClientRect: () => RectLike },
  viewport: Viewport,
): Box {
  const raw = element.getBoundingClientRect();
  const left = clamp(raw.left - SPOTLIGHT_PADDING, 4, viewport.width - 4);
  const top = clamp(raw.top - SPOTLIGHT_PADDING, 4, viewport.height - 4);
  const right = clamp(raw.right + SPOTLIGHT_PADDING, 4, viewport.width - 4);
  const bottom = clamp(raw.bottom + SPOTLIGHT_PADDING, 4, viewport.height - 4);
  return {
    left,
    top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

type Side = 'top' | 'bottom' | 'left' | 'right';

function autoOrder(box: Box, viewport: Viewport): Side[] {
  if (box.left < viewport.width * 0.32) {
    return ['right', 'bottom', 'top', 'left'];
  }
  if (box.top < viewport.height * 0.28) {
    return ['bottom', 'right', 'left', 'top'];
  }
  return ['top', 'bottom', 'right', 'left'];
}

export function computeCardPosition({
  box,
  card,
  viewport,
  step,
}: {
  box: Box | null;
  card: CardSize;
  viewport: Viewport;
  step: TourStep;
}): { left: number; top: number } {
  const width = card.width || 380;
  const height = card.height || 280;
  const centered = {
    left: Math.max(VIEWPORT_MARGIN, (viewport.width - width) / 2),
    top: Math.max(VIEWPORT_MARGIN, (viewport.height - height) / 2),
  };
  if (!box) {
    return centered;
  }
  if (viewport.width < MOBILE_BREAKPOINT) {
    return {
      left: Math.max(VIEWPORT_MARGIN, (viewport.width - width) / 2),
      top: Math.max(VIEWPORT_MARGIN, viewport.height - height - VIEWPORT_MARGIN),
    };
  }
  const spaces: Record<Side, number> = {
    top: box.top,
    bottom: viewport.height - (box.top + box.height),
    left: box.left,
    right: viewport.width - (box.left + box.width),
  };
  const fits = (side: Side) => {
    if (side === 'left' || side === 'right') {
      return spaces[side] >= width + CARD_GAP;
    }
    return spaces[side] >= height + CARD_GAP;
  };
  const placement = step.placement ?? 'auto';
  let side: Side | 'center';
  if (placement === 'center') {
    side = 'center';
  } else if (placement === 'auto') {
    const order = autoOrder(box, viewport);
    side = order.find(fits) ?? order[0] ?? 'bottom';
  } else {
    side = placement;
    if (!fits(side)) {
      const order: Side[] = ['right', 'bottom', 'left', 'top'];
      side = order.find(fits) ?? side;
    }
  }
  if (side === 'center') {
    return centered;
  }
  let left = centered.left;
  let top = centered.top;
  const centerY = box.top + (box.height - height) / 2;
  const centerX = box.left + (box.width - width) / 2;
  if (side === 'right') {
    left = box.left + box.width + CARD_GAP;
    top = centerY;
  } else if (side === 'left') {
    left = box.left - width - CARD_GAP;
    top = centerY;
  } else if (side === 'bottom') {
    left = centerX;
    top = box.top + box.height + CARD_GAP;
  } else {
    left = centerX;
    top = box.top - height - CARD_GAP;
  }
  return {
    left: clamp(left, VIEWPORT_MARGIN, viewport.width - width - VIEWPORT_MARGIN),
    top: clamp(top, VIEWPORT_MARGIN, viewport.height - height - VIEWPORT_MARGIN),
  };
}
