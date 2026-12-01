import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

const KEYBOARD_MIN_HEIGHT = 120;

export function useMobileKeyboardViewport(enabled: boolean, inputRef: RefObject<HTMLInputElement | null>) {
  const [visibleArea, setVisibleArea] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    if (!enabled) {
      setVisibleArea(null);
      return;
    }

    const mobile = window.matchMedia('(max-width: 767px), (max-width: 1023px) and (any-pointer: coarse)');
    const viewport = window.visualViewport;
    let width = window.innerWidth;
    let fullHeight = window.innerHeight;
    let open = false;
    let wasFocused = false;
    let resizedWhileTyping = false;

    const update = () => {
      if (!mobile.matches || Math.abs((viewport?.scale ?? 1) - 1) > 0.05) {
        open = false;
        wasFocused = false;
        resizedWhileTyping = false;
        setVisibleArea(null);
        return;
      }

      const height = Math.floor(Math.min(viewport?.height ?? window.innerHeight, window.innerHeight));
      const focused = inputRef.current !== null && document.activeElement === inputRef.current;
      if (width !== window.innerWidth || (!focused && !open)) {
        width = window.innerWidth;
        fullHeight = Math.max(window.innerHeight, height);
      } else {
        fullHeight = Math.max(fullHeight, height);
      }

      if (focused && !wasFocused) resizedWhileTyping = false;
      const resized = (focused || open) && fullHeight - height >= KEYBOARD_MIN_HEIGHT;
      if (resized) resizedWhileTyping = true;
      wasFocused = focused;
      // Some mobile previews keep the viewport size when opening their keyboard. In that
      // case use input focus, and switch back to viewport events once the keyboard resizes it.
      open = resized || (focused && !resizedWhileTyping);
      const next = open ? { top: Math.round(viewport?.offsetTop ?? 0), height } : null;
      setVisibleArea(current => current?.height === next?.height && current?.top === next?.top ? current : next);
    };

    update();
    mobile.addEventListener('change', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      mobile.removeEventListener('change', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, [enabled, inputRef]);

  return enabled ? visibleArea : null;
}
