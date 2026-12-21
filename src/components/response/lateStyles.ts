// Calls `callback` whenever a web font or stylesheet finishes loading, since either can resize text
// after a layout was first measured. Returns a cleanup function.
export function onLateStyles(callback: () => void) {
  const handleLoad = (event: Event) => {
    if (event.target instanceof HTMLLinkElement && event.target.rel === 'stylesheet') callback();
  };
  document.fonts?.addEventListener('loadingdone', callback);
  // Load events don't bubble, so listen during capture to hear every stylesheet in the document.
  document.addEventListener('load', handleLoad, true);
  return () => {
    document.fonts?.removeEventListener('loadingdone', callback);
    document.removeEventListener('load', handleLoad, true);
  };
}
