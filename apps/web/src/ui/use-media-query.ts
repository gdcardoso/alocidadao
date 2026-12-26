import { useSyncExternalStore } from 'react';

/**
 * Se a media query vale agora, acompanhando mudanças (girar o celular, redimensionar). Sem
 * `matchMedia` (jsdom), vale `false`: o layout de desktop.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () =>
      typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false,
    () => false,
  );
}
