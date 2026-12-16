import React, { useEffect, useState } from 'react';
import {
  getOfflineState,
  subscribeToOfflineState,
  formatSnapshotAge,
} from '../lib/offline.js';

/**
 * A slim strip above the app that tells the truth about the connection.
 *
 * It shows nothing when everything is normal — a permanent "Online" badge is
 * noise. It appears only when something is actually different from what the user
 * expects, and it says which:
 *
 *   • offline, showing a saved copy  → how old that copy is
 *   • offline, nothing saved         → that the app will not open a file
 *   • back online                    → a brief confirmation, then it goes away
 *
 * testids: offline-banner, offline-banner-age, offline-banner-reconnected
 */
export default function OfflineBanner({ testId = 'offline-banner' }) {
  const [offlineState, setOfflineState] = useState(() => getOfflineState());
  const [justReconnected, setJustReconnected] = useState(false);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => subscribeToOfflineState(setOfflineState), []);

  useEffect(() => {
    if (!offlineState.online) {
      setWasOffline(true);
      setJustReconnected(false);
      return undefined;
    }
    if (wasOffline) {
      setJustReconnected(true);
      setWasOffline(false);
      const id = setTimeout(() => setJustReconnected(false), 4000);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [offlineState.online, wasOffline]);

  if (offlineState.online && !justReconnected) return null;

  if (justReconnected) {
    return (
      <div
        data-testid="offline-banner-reconnected"
        role="status"
        className="flex items-center justify-center gap-2 px-3 py-1.5 text-[11.5px] font-medium bg-emerald-500/15 text-emerald-300 border-b border-emerald-500/20"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
        Back online — your files are up to date.
      </div>
    );
  }

  const age = offlineState.hasSnapshot
    ? formatSnapshotAge(offlineState.snapshotAgeMs)
    : '';

  return (
    <div
      data-testid={testId}
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 px-3 py-1.5 text-[11.5px] font-medium bg-amber-500/15 text-amber-200 border-b border-amber-500/20"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
      {offlineState.hasSnapshot ? (
        <>
          <span>Offline — showing a saved copy</span>
          {age && (
            <span data-testid="offline-banner-age" className="text-amber-300/70">
              from {age}
            </span>
          )}
          <span className="text-amber-300/60 hidden sm:inline">
            · changes are disabled
          </span>
        </>
      ) : (
        <span>Offline — no saved copy yet. Reconnect to load your files.</span>
      )}
    </div>
  );
}
