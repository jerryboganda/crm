import { useEffect } from 'react';

const counted = /^\(\d+\) /;

/** Puts how much waits before the page's own title, so it can be seen from another tab. */
export function useTitleCount(count: number) {
  useEffect(() => {
    const show = () => {
      const bare = document.title.replace(counted, '');
      const next = count && bare ? `(${count}) ${bare}` : bare;
      if (next !== document.title) document.title = next;
    };
    show();
    // Every page brings its own title, a moment after the page itself.
    const watch = new MutationObserver(show);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      document.title = document.title.replace(counted, '');
    };
  }, [count]);
}
