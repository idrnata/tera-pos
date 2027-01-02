import { useRef } from 'react';
import type React from 'react';

interface GestureState {
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  t: number;
  ignored: boolean;
  scrollEl: HTMLElement | null;
  scrollLeftAtStart: number;
}

function findScrollableHorizontalAncestor(
  target: Element,
  root: HTMLElement
): HTMLElement | null {
  let cur: Element | null = target;
  while (cur && cur !== root) {
    if (cur instanceof HTMLElement) {
      const style = window.getComputedStyle(cur);
      const ox = style.overflowX;
      if ((ox === 'auto' || ox === 'scroll') && cur.scrollWidth > cur.clientWidth + 6) {
        return cur;
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

function shouldIgnoreSwipeStart(target: EventTarget | null, root: HTMLElement): boolean {
  if (!(target instanceof Element)) return true;

  // Nested tab-swipe container owns gestures that begin inside it.
  const closestSwipeRoot = target.closest('[data-tab-swipe-root]');
  if (closestSwipeRoot && closestSwipeRoot !== root) return true;

  let cur: Element | null = target;
  while (cur && cur !== root) {
    const tag = cur.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      tag === 'CANVAS'
    ) {
      return true;
    }
    if (cur.hasAttribute('data-no-tab-swipe')) return true;
    if (cur.getAttribute('role') === 'slider') return true;
    cur = cur.parentElement;
  }
  return false;
}

function canScrollConsumeSwipe(
  start: GestureState,
  dx: number
): boolean {
  const el = start.scrollEl;
  if (!el) return false;
  // If the inner horizontal scroller actually moved while dragging, let it win.
  if (Math.abs(el.scrollLeft - start.scrollLeftAtStart) > 4) return true;
  if (dx < 0) {
    // Swiping left: let inner container scroll right if it still has room.
    return el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
  }
  // Swiping right: let inner container scroll left if it isn't at start.
  return el.scrollLeft > 4;
}

interface UseTabSwipeOptions<T extends string> {
  tabs: readonly T[];
  activeTab: T;
  onChangeTab: (next: T) => void;
  onBoundarySwipe?: (direction: 'prev' | 'next') => void;
  disabled?: boolean;
  minDistance?: number;
}

export function useTabSwipe<T extends string>({
  tabs,
  activeTab,
  onChangeTab,
  onBoundarySwipe,
  disabled = false,
  minDistance = 42,
}: UseTabSwipeOptions<T>): {
  'data-tab-swipe-root': 'true';
  style: React.CSSProperties;
  onTouchStart: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchMove: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchEnd: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: () => void;
  onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
} {
  const touchRef = useRef<GestureState | null>(null);
  const pointerRef = useRef<GestureState | null>(null);
  const lastSwitchAtRef = useRef(0);

  const beginGesture = (
    clientX: number,
    clientY: number,
    target: EventTarget | null,
    root: HTMLElement
  ): GestureState | null => {
    if (disabled || tabs.length <= 1) return null;
    // Respect OS edge back/forward gestures.
    if (clientX < 12 || clientX > window.innerWidth - 12) return null;
    const ignored = shouldIgnoreSwipeStart(target, root);
    const scrollEl =
      !ignored && target instanceof Element
        ? findScrollableHorizontalAncestor(target, root)
        : null;
    return {
      x: clientX,
      y: clientY,
      lastX: clientX,
      lastY: clientY,
      t: Date.now(),
      ignored,
      scrollEl,
      scrollLeftAtStart: scrollEl ? scrollEl.scrollLeft : 0,
    };
  };

  const finishGesture = (
    start: GestureState | null,
    endX: number,
    endY: number,
    root: HTMLElement
  ) => {
    if (!start || start.ignored || disabled || tabs.length <= 1) return;
    const now = Date.now();
    // Deduplicate when a browser dispatches both touch and pointer events.
    if (now - lastSwitchAtRef.current < 260) return;
    if (now - start.t > 1200) return;

    const dx = endX - start.x;
    const dy = endY - start.y;

    if (Math.abs(dx) < minDistance) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.15) return;
    if (canScrollConsumeSwipe(start, dx)) return;

    const currentIndex = tabs.indexOf(activeTab);
    if (currentIndex === -1) return;

    const nextIndex = dx < 0 ? currentIndex + 1 : currentIndex - 1;
    if (nextIndex < 0) {
      if (onBoundarySwipe) {
        lastSwitchAtRef.current = now;
        onBoundarySwipe('prev');
      }
      return;
    }
    if (nextIndex >= tabs.length) {
      if (onBoundarySwipe) {
        lastSwitchAtRef.current = now;
        onBoundarySwipe('next');
      }
      return;
    }

    lastSwitchAtRef.current = now;
    onChangeTab(tabs[nextIndex]);

    // Gently keep the newly active tab pill visible inside scrollable tab bars.
    window.requestAnimationFrame(() => {
      const activePill = root.querySelector<HTMLElement>('[data-tab-active="true"]');
      activePill?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    });
  };

  const onTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) {
      touchRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchRef.current = beginGesture(t.clientX, t.clientY, e.target, e.currentTarget);
  };

  const onTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!touchRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchRef.current.lastX = t.clientX;
    touchRef.current.lastY = t.clientY;
  };

  const onTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    finishGesture(start, t ? t.clientX : start.lastX, t ? t.clientY : start.lastY, e.currentTarget);
  };

  const onTouchCancel = () => {
    touchRef.current = null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) {
      pointerRef.current = null;
      return;
    }
    pointerRef.current = beginGesture(e.clientX, e.clientY, e.target, e.currentTarget);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!pointerRef.current || e.pointerType === 'mouse' || !e.isPrimary) return;
    pointerRef.current.lastX = e.clientX;
    pointerRef.current.lastY = e.clientY;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const start = pointerRef.current;
    pointerRef.current = null;
    if (!start || e.pointerType === 'mouse' || !e.isPrimary) return;
    finishGesture(start, e.clientX, e.clientY, e.currentTarget);
  };

  const onPointerCancel = () => {
    pointerRef.current = null;
  };

  const onClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (Date.now() - lastSwitchAtRef.current < 320) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return {
    'data-tab-swipe-root': 'true',
    style: { touchAction: 'pan-y' },
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onClickCapture,
  };
}
