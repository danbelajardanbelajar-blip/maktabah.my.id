// On phones, a text field that opens the on-screen keyboard is moved up near the top of the area still visible
// above the keyboard, so suggestions and dropdowns under it can be seen while typing. Tanya AI manages its own
// layout (use-mobile-keyboard-viewport.ts) and marks its field data-keyboard-lift="off".
import { useEffect } from 'react';

const MOBILE = '(max-width: 767px), (max-width: 1023px) and (any-pointer: coarse)';
const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'number', 'password']);
/** Space left above the field once lifted. */
export const LIFT_MARGIN = 12;

/** Fields that open the keyboard: text-like inputs, text areas and editable text. */
export function opensKeyboard(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement) || element.closest('[data-keyboard-lift="off"]')) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  if (element instanceof HTMLInputElement) return TEXT_TYPES.has(element.type) && !element.readOnly && !element.disabled;
  return element.isContentEditable;
}

/** How far to scroll so the field's top sits LIFT_MARGIN below the visible top; 0 when it is already there or above. */
export function liftDistance(fieldTop: number, visibleTop: number) {
  return Math.max(0, Math.round(fieldTop - visibleTop - LIFT_MARGIN));
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

export function useKeyboardLift() {
  useEffect(() => {
    const mobile = window.matchMedia(MOBILE);
    const viewport = window.visualViewport;
    const root = document.documentElement;
    let field: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let spacer: HTMLDivElement | null = null;

    const keyboardOpen = () => Boolean(viewport && window.innerHeight - viewport.height > 120);
    const lift = () => {
      if (!field || document.activeElement !== field) return;
      const top = field.getBoundingClientRect().top, visibleTop = viewport?.offsetTop ?? 0;
      const distance = liftDistance(top, visibleTop);
      if (!distance) return;
      const parent = scrollParent(field);
      if (parent) { parent.scrollBy({ top: distance, behavior: 'smooth' }); return; }
      // A short page cannot scroll far enough: room is added below it while typing.
      if (!spacer) {
        spacer = document.createElement('div');
        spacer.setAttribute('aria-hidden', 'true');
        spacer.dataset.keyboardSpacer = '';
        document.body.appendChild(spacer);
      }
      spacer.style.height = `${Math.round(window.innerHeight * 0.7)}px`;
      window.scrollBy({ top: distance, behavior: 'smooth' });
    };
    const markOpen = () => root.classList.toggle('keyboard-open', Boolean(field) && (keyboardOpen() || document.activeElement === field));

    const focusIn = (event: FocusEvent) => {
      if (!mobile.matches || !opensKeyboard(event.target as Element)) return;
      field = event.target as HTMLElement;
      markOpen();
      // Wait for the keyboard to finish opening (and the browser's own scroll) before lifting.
      clearTimeout(timer);
      timer = setTimeout(lift, 350);
    };
    const focusOut = () => {
      clearTimeout(timer);
      // Moving straight to another field keeps the lift; leaving fields altogether undoes it.
      setTimeout(() => {
        if (opensKeyboard(document.activeElement) && mobile.matches) return;
        field = null;
        root.classList.remove('keyboard-open');
        spacer?.remove();
        spacer = null;
      }, 100);
    };
    const resized = () => { markOpen(); if (field && keyboardOpen()) { clearTimeout(timer); timer = setTimeout(lift, 120); } };

    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
    viewport?.addEventListener('resize', resized);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('focusout', focusOut);
      viewport?.removeEventListener('resize', resized);
      root.classList.remove('keyboard-open');
      spacer?.remove();
    };
  }, []);
}
