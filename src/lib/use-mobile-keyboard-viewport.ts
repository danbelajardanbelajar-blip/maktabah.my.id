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

    const mobile = window.matchMedia('(max-width: 1023px) and (pointer: coarse)');
    const viewport = window.visualViewport;
    let width = window.innerWidth;
    let fullHeight = window.innerHeight;
    let open = false;

    const update = () => {
      if (!mobile.matches || Math.abs((viewport?.scale ?? 1) - 1) > 0.05) {
        open = false;
        setVisibleArea(null);
        return;
      }

      const height = Math.floor(viewport?.height ?? window.innerHeight);
      const focused = inputRef.current !== null && document.activeElement === inputRef.current;
      if (width !== window.innerWidth || (!focused && !open)) {
        width = window.innerWidth;
        fullHeight = Math.max(window.innerHeight, height);
      } else {
        fullHeight = Math.max(fullHeight, height);
      }

      // Focus alone also occurs with physical keyboards. Keep the layout stable while the
      // on-screen keyboard is animating away or the user opens the category dropdown.
      open = (focused || open) && fullHeight - height >= KEYBOARD_MIN_HEIGHT;
      const next = open ? { top: Math.round(viewport?.offsetTop ?? 0), height } : null;
      setVisibleArea(current => current?.height === next?.height && current?.top === next?.top ? current : next);
    };

    update();
    mobile.addEventListener('change', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    return () => {
      mobile.removeEventListener('change', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
    };
  }, [enabled, inputRef]);

  return enabled ? visibleArea : null;
}
