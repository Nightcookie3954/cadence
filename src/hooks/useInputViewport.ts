import { useEffect, useState } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** True for text-like inputs, textareas, selects and contenteditable elements. */
export function isEditableElement(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return el.isContentEditable === true;
}

function coarsePointer(): boolean {
  try {
    return (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches
    );
  } catch {
    return false;
  }
}

const KEYBOARD_INSET = 140;

/**
 * True when an input/textarea/select currently has focus. Used to tuck the
 * bottom navigation away while typing.
 */
export function useEditableFocus(): boolean {
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    let timer: number | null = null;
    const sync = () => setFocused(isEditableElement(document.activeElement));
    const onFocusIn = () => {
      if (timer !== null) window.clearTimeout(timer);
      sync();
    };
    const onFocusOut = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(sync, 0);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    sync();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  return focused;
}

/**
 * Detects a soft keyboard by comparing the visual viewport against the largest
 * viewport height seen on this orientation. Touch devices only, so resizing a
 * desktop window never hides navigation.
 */
export function useKeyboardVisible(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let baseline = 0;
    let frame: number | null = null;

    const measure = () => {
      const vv = window.visualViewport;
      const height = vv ? vv.height : window.innerHeight;
      if (!coarsePointer()) {
        setOpen(false);
        return;
      }
      baseline = Math.max(baseline, height);
      const inset = baseline - height;
      setOpen(inset > KEYBOARD_INSET);
    };

    const schedule = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    };

    const onOrientation = () => {
      baseline = 0;
      schedule();
    };

    measure();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', schedule);
    vv?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', onOrientation);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      vv?.removeEventListener('resize', schedule);
      vv?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', onOrientation);
    };
  }, []);

  return open;
}

/** True while a sheet/modal dialog is mounted anywhere in the document. */
export function useOverlayOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const check = () =>
      setOpen(Boolean(document.querySelector('.sheet-backdrop, [role="dialog"][aria-modal="true"]')));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return open;
}

/**
 * Global keyboard/input viewport assistance:
 * - tracks the visual viewport height in `--vv-height`
 * - toggles `keyboard-open` on <html> so sheets shrink and sticky action bars
 *   stop floating over focused fields
 * - scrolls the focused field to the centre of the scrolling sheet
 */
export function useInputViewportAssist(): void {
  useEffect(() => {
    const root = document.documentElement;
    let baseline = 0;
    let keyboardOpen = false;
    let focusTimer: number | null = null;
    let viewportTimer: number | null = null;

    const setKeyboardOpen = (next: boolean) => {
      if (keyboardOpen === next) return;
      keyboardOpen = next;
      root.classList.toggle('keyboard-open', next);
    };

    const syncViewport = () => {
      const vv = window.visualViewport;
      const height = vv ? vv.height : window.innerHeight;
      root.style.setProperty('--vv-height', `${Math.round(height)}px`);

      if (!coarsePointer()) {
        baseline = height;
        setKeyboardOpen(false);
        return;
      }
      baseline = Math.max(baseline, height);
      setKeyboardOpen(baseline - height > KEYBOARD_INSET);
    };

    const revealFocused = (smoothDelay = false) => {
      const active = document.activeElement;
      if (!isEditableElement(active)) return;
      const run = () => {
        // Re-check focus: the field may have blurred while timers waited.
        if (document.activeElement !== active) return;
        active.scrollIntoView({ block: 'center', inline: 'nearest' });
      };
      if (smoothDelay) {
        if (focusTimer !== null) window.clearTimeout(focusTimer);
        focusTimer = window.setTimeout(run, 80);
      } else {
        run();
      }
    };

    const onFocusIn = () => {
      if (!isEditableElement(document.activeElement)) return;
      // Wait one frame so the sheet has applied any keyboard class changes.
      window.requestAnimationFrame(() => revealFocused(false));
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => revealFocused(false), 280);
    };

    const onViewportChange = () => {
      syncViewport();
      if (viewportTimer !== null) window.clearTimeout(viewportTimer);
      viewportTimer = window.setTimeout(() => {
        viewportTimer = null;
        revealFocused(false);
      }, 70);
    };

    const onOrientation = () => {
      baseline = 0;
      onViewportChange();
    };

    syncViewport();
    document.addEventListener('focusin', onFocusIn);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', onViewportChange);
    vv?.addEventListener('scroll', onViewportChange);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onOrientation);
    return () => {
      if (focusTimer !== null) window.clearTimeout(focusTimer);
      if (viewportTimer !== null) window.clearTimeout(viewportTimer);
      document.removeEventListener('focusin', onFocusIn);
      vv?.removeEventListener('resize', onViewportChange);
      vv?.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onOrientation);
      root.classList.remove('keyboard-open');
      root.style.removeProperty('--vv-height');
    };
  }, []);
}
