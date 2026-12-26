import { useEffect } from 'react';

const least = 120;

/**
 * Marks the page while a phone's keyboard is open and says how much of the screen is left above it. An iPhone lays the
 * keyboard over the page without telling the page, so whatever must stay in sight is sized by this.
 */
export function useKeyboardRoom() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const phone = matchMedia('(max-width: 719px)');
    let tallest = 0;
    let width = 0;
    const fit = () => {
      // Whoever has zoomed in sees less of the page for another reason.
      if (view.scale > 1.05) return;
      if (width !== view.width) [width, tallest] = [view.width, 0];
      tallest = Math.max(tallest, view.height);
      const typing = document.activeElement?.matches('input, textarea, select');
      root.toggleAttribute('data-keyboard', phone.matches && !!typing && tallest - view.height > least);
      root.style.setProperty('--seen-height', `${view.height}px`);
      root.style.setProperty('--seen-top', `${view.offsetTop}px`);
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    document.addEventListener('focusin', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      document.removeEventListener('focusin', fit);
      root.removeAttribute('data-keyboard');
    };
  }, []);
}
