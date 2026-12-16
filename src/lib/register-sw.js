/**
 * Service worker registration (Step 15).
 *
 * Kept out of the React tree on purpose: registration must work even if the app
 * crashes while rendering, and it should not re-run on every render.
 *
 * In development the worker is NOT registered. A cache in front of the Vite dev
 * server means editing a file and seeing the old one, which wastes hours. The
 * offline path is verified against a production build.
 */

const SW_URL = '/sw.js';

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  if (!import.meta.env.PROD) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(SW_URL, { scope: '/' })
      .catch(() => {
        // Registration fails on insecure origins and in private modes. The app
        // works without it; there is nothing useful to tell the user here.
      });
  });
}

/**
 * When a new worker is waiting, the page is running an old bundle. Reload once
 * so the user gets the build they just downloaded, but only when the tab is
 * visible — never yank the page out from under someone mid-upload.
 */
export function watchForServiceWorkerUpdates() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (document.visibilityState === 'visible') {
      window.location.reload();
    }
  });
}
