/**
 * Offline state for the app shell (Step 15).
 *
 * This module is deliberately the only place that knows whether the browser is
 * online, how old the cached file list is, and whether writing is safe. Every
 * component asks it rather than reading `navigator.onLine` directly, because
 * `navigator.onLine` lies: it reports true on a captive portal and on a LAN with
 * no route to the internet.
 */

const listeners = new Set();

const state = {
  // navigator.onLine is a hint, not the truth. `reachable` is what the last
  // request actually proved.
  navigatorOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
  reachable: true,
  // Epoch ms of the snapshot the service worker served, when known.
  snapshotAt: null,
  snapshotFromCache: false,
};

function emit() {
  const snapshot = getOfflineState();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch (error) {
      // A broken listener must never stop the others from updating.
    }
  }
}

export function getOfflineState() {
  const online = state.navigatorOnline && state.reachable;
  return {
    online,
    navigatorOnline: state.navigatorOnline,
    reachable: state.reachable,
    // There is a snapshot if the UI has something to show offline.
    hasSnapshot: Boolean(state.snapshotAt),
    snapshotAt: state.snapshotAt,
    snapshotFromCache: state.snapshotFromCache,
    snapshotAgeMs: state.snapshotAt ? Date.now() - state.snapshotAt : null,
    // Writes are refused when we know the network is down. We do not guess: if a
    // request has not failed yet, the app is allowed to try.
    canWrite: online,
  };
}

export function subscribeToOfflineState(listener) {
  listeners.add(listener);
  listener(getOfflineState());
  return () => listeners.delete(listener);
}

/** Call when any request succeeds — that is the only proof we are online. */
export function markReachable() {
  let changed = false;
  if (!state.reachable) {
    state.reachable = true;
    changed = true;
  }
  if (!state.navigatorOnline) {
    state.navigatorOnline = true;
    changed = true;
  }
  if (changed) emit();
}

/**
 * Call when a request fails with a network error. A 4xx/5xx response is not an
 * offline signal — the server answered, so we are online and it is telling us
 * something is wrong.
 */
export function markUnreachable() {
  let changed = false;
  if (state.reachable) {
    state.reachable = false;
    changed = true;
  }
  if (changed) emit();
}

/** Record that the file list came from the service worker's snapshot. */
export function markSnapshot({ cachedAt = null, fromCache = false } = {}) {
  state.snapshotAt = cachedAt ? Number(cachedAt) : Date.now();
  state.snapshotFromCache = fromCache;
  emit();
}

export function clearSnapshot() {
  state.snapshotAt = null;
  state.snapshotFromCache = false;
  emit();
}

// ---------------------------------------------------------------- browser wiring

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    state.navigatorOnline = true;
    emit();
  });
  window.addEventListener('offline', () => {
    state.navigatorOnline = false;
    emit();
  });
  // The app may be opened while already offline; probe reachability once so the
  // banner is correct before the first API call fails.
  if (!state.navigatorOnline) {
    state.reachable = false;
  }
}

/**
 * A fetch wrapper that keeps the offline state honest.
 *
 * It does not retry and it does not queue writes: Tale Cloud stores files, and
 * silently replaying an upload later is how you end up with duplicates. It only
 * records whether the server answered.
 */
export async function trackedFetch(input, init) {
  try {
    const response = await fetch(input, init);
    markReachable();
    return response;
  } catch (error) {
    // An AbortError means the caller cancelled on purpose; that says nothing
    // about the network.
    if (error?.name !== 'AbortError') markUnreachable();
    throw error;
  }
}

/** Human-readable age, e.g. "3 hours ago". */
export function formatSnapshotAge(ageMs) {
  if (ageMs == null) return '';
  const minutes = Math.floor(ageMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * Message the service worker. Returns false when no worker controls the page,
 * which is normal on the very first load.
 */
export function messageServiceWorker(message) {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return false;
  navigator.serviceWorker.controller.postMessage(message);
  return true;
}

/** Forget the cached file list — call this on sign-out. */
export function clearCachedUserData() {
  clearSnapshot();
  return messageServiceWorker({ type: 'CLEAR_USER_DATA' });
}
