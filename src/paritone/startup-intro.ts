/** Start once artwork, app and native window are ready. CSS owns the frame clock. */
export function mountStartupIntro(reduced: () => boolean): void {
  const intro = document.querySelector<HTMLElement>('#startup-intro');
  if (!intro) return;
  const root = document.documentElement;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const listener = { signal: events.signal };
  let nativeVisible = window.paritoneDesktopHost?.isWindowVisible?.() ?? true;
  let artworkReady = false, raf = 0;
  let unsubscribe: (() => void) | undefined;
  const observer = new MutationObserver(sync);

  function finish() {
    if (events.signal.aborted) return;
    events.abort();
    observer.disconnect();
    unsubscribe?.();
    cancelAnimationFrame(raf);
    delete root.dataset.startupIntro;
    intro!.remove();
  }
  function sync() {
    if (events.signal.aborted) return;
    if (reduced()) { finish(); return; }
    if (!nativeVisible || document.hidden || !artworkReady || document.body.dataset.ready !== 'true') {
      cancelAnimationFrame(raf); raf = 0;
      intro!.dataset.playback = 'paused';
    } else if (!raf && intro!.dataset.playback !== 'playing') {
      // Let the paused first frame paint before starting or resuming the sequence.
      raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => {
        raf = 0;
        intro!.dataset.playback = 'playing';
      }); });
    }
  }
  if (reduced()) { finish(); return; }
  root.dataset.startupIntro = 'playing';
  document.addEventListener('pointerdown', finish, { ...listener, capture: true });
  document.addEventListener('keydown', finish, { ...listener, capture: true });
  window.addEventListener('pagehide', finish, listener);
  document.addEventListener('visibilitychange', sync, listener);
  motion.addEventListener('change', sync, listener);
  intro.addEventListener('animationend', event => {
    if (event.target === intro && event.animationName === 'intro-exit') finish();
  }, listener);
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-ready'] });
  observer.observe(root, { attributes: true, attributeFilter: ['data-reduced'] });
  unsubscribe = window.paritoneDesktopHost?.onWindowVisibility?.(visible => { nativeVisible = visible; sync(); });
  void Promise.all([document.fonts.ready, ...Array.from(intro.querySelectorAll('img'), img => img.decode())])
    .then(() => { artworkReady = true; sync(); }, finish);
}
