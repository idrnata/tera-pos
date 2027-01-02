import { useRef } from 'react';
import type React from 'react';

function isHorizontallyScrollable(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  const ox = style.overflowX;
  if (ox !== 'auto' && ox !== 'scroll') return false;
  return el.scrollWidth > el.clientWidth + 2;
}

function shouldIgnoreSwipeStart(target: EventTarget | null, root: HTMLElement): boolean {
  if (!(target instanceof Element)) return true;

  // Nested tab-swipe container owns gestures that begin inside it.
  const closestSwipeRoot = target.closest('[data-tab-swipe-root]');
  if (closestSwipeRoot && closestSwipeRoot !== root) return true;

  let cur: Element | null = target;
  while (cur && cur !== root) {
    const tag = cur.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (cur.hasAttribute('data-no-tab-swipe')) return true;
    if (cur.getAttribute('role') === 'slider') return true;
    if (cur instanceof HTMLElement && isHorizontallyScrollable(cur)) return true;
    cur = cur.parentElement;
  }
  return false;
}

interface UseTabSwipeOptions<T extends string> {
  tabs: readonly T[];
  activeTab: T;
  onChangeTab: (next: T) => void;
  disabled?: boolean;
  minDistance?: number;
}

export function useTabSwipe<T extends string>({
  tabs,
  activeTab,
  onChangeTab,
  disabled = false,
  minDistance = 64,
}: UseTabSwipeOptions<T>): {
  'data-tab-swipe-root': 'true';
  onTouchStart: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchEnd: (e: React.TouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
} {
  const startRef = useRef<{ x: number; y: number; t: number; ignored: boolean } | null>(null);

  const onTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (disabled || tabs.length <= 1 || e.touches.length !== 1) {
      startRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // Respect OS back/forward edge gestures.
    if (touch.clientX < 18 || touch.clientX > window.innerWidth - 18) {
      startRef.current = null;
      return;
    }
    const ignored = shouldIgnoreSwipeStart(e.target, e.currentTarget);
    startRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now(), ignored };
  };

  const onTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = startRef.current;
    startRef.current = null;
    if (!start || start.ignored || disabled || tabs.length <= 1 || e.changedTouches.length !== 1) {
      return;
    }
    const elapsed = Date.now() - start.t;
    if (elapsed > 650) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) < minDistance) return;
    if (Math.abs(dx) < Math.abs(dy) * 1.5) return;

    const currentIndex = tabs.indexOf(activeTab);
    if (currentIndex === -1) return;

    const nextIndex = dx < 0 ? currentIndex + 1 : currentIndex - 1;
    if (nextIndex < 0 || nextIndex >= tabs.length) return;

    onChangeTab(tabs[nextIndex]);
  };

  const onTouchCancel = () => {
    startRef.current = null;
  };

  return {
    'data-tab-swipe-root': 'true',
    onTouchStart,
    onTouchEnd,
    onTouchCancel,
  };
}
