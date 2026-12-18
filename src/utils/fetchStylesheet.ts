import { useEffect } from 'react';
import { PREFIX } from './Prefix';

// One link per stylesheet, shared by every component that uses it.
const stylesheets = new Map<string, { link: HTMLLinkElement; users: number }>();

export const useFetchStylesheet = (stylesheetPath: string | undefined): void => {
  useEffect(() => {
    if (!stylesheetPath) {
      return () => {};
    }

    let stylesheet = stylesheets.get(stylesheetPath);
    if (!stylesheet) {
      const link = document.createElement('link');
      link.type = 'text/css';
      link.rel = 'stylesheet';
      link.href = `${PREFIX}${stylesheetPath}`;
      link.dataset.stylesheetPath = stylesheetPath;
      document.head.appendChild(link);
      stylesheet = { link, users: 0 };
      stylesheets.set(stylesheetPath, stylesheet);
    }
    stylesheet.users += 1;
    const current = stylesheet;

    return () => {
      current.users -= 1;
      // Removal waits for the rest of this commit, so a component that replaces this one
      // with the same stylesheet (such as the live trial after the startup preview) keeps
      // the loaded link instead of downloading and applying it again.
      queueMicrotask(() => {
        if (current.users > 0 || stylesheets.get(stylesheetPath) !== current) return;
        stylesheets.delete(stylesheetPath);
        current.link.remove();
      });
    };
  }, [stylesheetPath]);
};
