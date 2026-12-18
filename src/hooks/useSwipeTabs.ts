import { useCallback, useEffect, useRef, useState } from 'react';
import type { TabId } from '../types';

interface Gesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastT: number;
  /** Horizontal velocity in px/ms, from the last pointer move. */
  velocity: number;
  mode: 'nav' | 'page';
  active: boolean;
  pageWidth: number;
  itemStep: number;
  startIndex: number;
  progress: number;
}

export interface SwipeTabs {
  tab: TabId;
  /** Continuous tab position, e.g. 1.4 between Focus (1) and Schedule (2). */
  progress: number;
  dragging: boolean;
  /** Page indexes that must stay mounted around `progress` during a gesture. */
  visibleIndexes: number[];
  changeTab: (next: TabId) => void;
}

const DRAG_THRESHOLD = 8;
const SCREEN_COMMIT = 0.25;
const FLICK_PROGRESS_PER_MS = 0.0006;
const CLICK_SUPPRESS_MS = 350;
const SETTLE_MS = 280;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Tab state with touch/mouse gesture handling, modelled on Unplug's
 * FloatingNavBar: dragging the bar moves the bubble and page together, and a
 * horizontal swipe anywhere on the page switches tabs. The incoming page sits
 * beside the current one so both stay visible while dragging and settling.
 */
export function useSwipeTabs(order: readonly TabId[], initial: TabId): SwipeTabs {
  const initialIndex = Math.max(0, order.indexOf(initial));
  const [tab, setTab] = useState<TabId>(initial);
  const [progress, setProgress] = useState(initialIndex);
  const [dragging, setDragging] = useState(false);

  const tabRef = useRef<TabId>(initial);
  const progressRef = useRef(initialIndex);
  const gestureRef = useRef<Gesture | null>(null);
  const rafRef = useRef<number | null>(null);
  const animRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef(0);

  const setProgressValue = useCallback((value: number) => {
    progressRef.current = value;
    setProgress(value);
  }, []);

  const cancelAnimation = useCallback(() => {
    if (animRef.current !== null) {
      cancelAnimationFrame(animRef.current);
      animRef.current = null;
    }
  }, []);

  const animateProgress = useCallback(
    (targetIndex: number, from?: number) => {
      cancelAnimation();
      const start = from ?? progressRef.current;
      if (prefersReducedMotion() || Math.abs(targetIndex - start) < 0.0005) {
        setProgressValue(targetIndex);
        return;
      }

      const startedAt = performance.now();
      setProgressValue(start);

      const step = (now: number) => {
        const t = clamp((now - startedAt) / SETTLE_MS, 0, 1);
        const value = start + (targetIndex - start) * easeOutCubic(t);
        setProgressValue(value);
        if (t < 1) {
          animRef.current = requestAnimationFrame(step);
        } else {
          animRef.current = null;
          setProgressValue(targetIndex);
        }
      };
      animRef.current = requestAnimationFrame(step);
    },
    [cancelAnimation, setProgressValue],
  );

  const changeTab = useCallback(
    (next: TabId) => {
      const index = order.indexOf(next);
      if (index < 0 || gestureRef.current) return;
      if (tabRef.current !== next) {
        tabRef.current = next;
        setTab(next);
      }
      animateProgress(index);
    },
    [order, animateProgress],
  );

  useEffect(() => {
    const frame = () => {
      const g = gestureRef.current;
      if (!g || !g.active) {
        rafRef.current = null;
        return;
      }
      setProgressValue(g.progress);
      rafRef.current = null;
    };

    const scheduleFrame = () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(frame);
    };

    const clearGesture = () => {
      gestureRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (gestureRef.current) return;
      // Let a running settle finish first; tapping another tab still retargets.
      if (animRef.current !== null) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      if (
        target.closest(
          'input, textarea, select, [contenteditable="true"], [contenteditable=""], [data-no-swipe]',
        )
      ) {
        return;
      }
      // Sheets, dialogs and toast cards are their own surfaces.
      if (target.closest('.sheet-backdrop, .sheet, .toast-stack, .achievement-toast')) return;
      if (document.querySelector('.sheet-backdrop')) return;

      const viewportEl = document.querySelector('.page-viewport') as HTMLElement | null;
      const frameEl = document.querySelector('.app-frame') as HTMLElement | null;
      const pageWidth =
        viewportEl?.getBoundingClientRect().width ||
        frameEl?.getBoundingClientRect().width ||
        window.innerWidth;
      if (pageWidth <= 0 || order.length < 2) return;

      const nav = target.closest('.bottom-nav');
      const startIndex = Math.max(0, order.indexOf(tabRef.current));
      let itemStep = pageWidth;

      if (nav) {
        const rect = nav.getBoundingClientRect();
        // Border-box width minus 2px border, 12px padding and 2px gaps leaves
        // one item step = (width - 12) / tabCount.
        itemStep = Math.max(40, (rect.width - 12) / order.length);
      }

      const now = performance.now();
      gestureRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastT: now,
        velocity: 0,
        mode: nav ? 'nav' : 'page',
        active: false,
        pageWidth,
        itemStep,
        startIndex,
        progress: startIndex,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      const g = gestureRef.current;
      if (!g || event.pointerId !== g.pointerId) return;

      const dx = event.clientX - g.startX;
      const dy = event.clientY - g.startY;

      if (!g.active) {
        // Vertical scrolling wins; abandon the gesture.
        if (Math.abs(dy) > DRAG_THRESHOLD && Math.abs(dy) >= Math.abs(dx)) {
          clearGesture();
          return;
        }
        if (Math.abs(dx) < DRAG_THRESHOLD || Math.abs(dx) <= Math.abs(dy)) return;
        g.active = true;
        setDragging(true);
      }

      if (event.cancelable) event.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - g.lastT);
      g.velocity = (event.clientX - g.lastX) / dt;
      g.lastX = event.clientX;
      g.lastT = now;

      // Dragging the bar moves the bubble with the finger (right = next tab);
      // swiping the page moves the page with the finger (left = next tab).
      const rawDelta = g.mode === 'nav' ? dx / g.itemStep : -dx / g.pageWidth;
      g.progress = clamp(g.startIndex + rawDelta, 0, order.length - 1);
      scheduleFrame();
    };

    const finishGesture = (event: PointerEvent, allowCommit: boolean) => {
      const g = gestureRef.current;
      if (!g || event.pointerId !== g.pointerId) return;
      clearGesture();
      if (!g.active) return;

      setDragging(false);
      suppressClickUntilRef.current = performance.now() + CLICK_SUPPRESS_MS;

      const count = order.length;
      const delta = g.progress - g.startIndex;
      const abs = Math.abs(delta);
      const now = performance.now();
      const velocity = now - g.lastT > 100 ? 0 : g.velocity;
      let targetIndex = g.startIndex;

      if (allowCommit && abs > 0) {
        if (g.mode === 'nav') {
          // Bar drag snaps to the nearest slot, like Unplug's bubble.
          targetIndex = clamp(
            g.startIndex + Math.sign(delta) * Math.round(abs),
            0,
            count - 1,
          );
        } else {
          const flick =
            Math.sign(velocity) === Math.sign(delta) &&
            Math.abs(velocity) / g.pageWidth >= FLICK_PROGRESS_PER_MS;
          if (abs >= 0.5) {
            targetIndex = clamp(
              g.startIndex + Math.sign(delta) * Math.round(abs),
              0,
              count - 1,
            );
          } else if (abs >= SCREEN_COMMIT || flick) {
            targetIndex = clamp(g.startIndex + Math.sign(delta), 0, count - 1);
          }
        }
      }

      if (targetIndex !== g.startIndex) {
        const nextTab = order[targetIndex];
        tabRef.current = nextTab;
        setTab(nextTab);
      }
      animateProgress(targetIndex, g.progress);
    };

    const onPointerUp = (event: PointerEvent) => finishGesture(event, true);
    const onPointerCancel = (event: PointerEvent) => finishGesture(event, false);

    // A drag that started on a button must not also fire its click.
    const onClickCapture = (event: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) {
        event.stopPropagation();
        event.preventDefault();
        suppressClickUntilRef.current = 0;
      }
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('click', onClickCapture, true);

    return () => {
      clearGesture();
      cancelAnimation();
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('click', onClickCapture, true);
    };
  }, [order, animateProgress, cancelAnimation, setProgressValue]);

  const tabIndex = Math.max(0, order.indexOf(tab));
  const low = clamp(Math.floor(progress), 0, order.length - 1);
  const high = clamp(Math.ceil(progress), 0, order.length - 1);
  const visibleSet = new Set<number>([tabIndex, low, high]);

  return {
    tab,
    progress,
    dragging,
    visibleIndexes: [...visibleSet].sort((a, b) => a - b),
    changeTab,
  };
}
