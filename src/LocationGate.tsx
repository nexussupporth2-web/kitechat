import { useCallback, useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { api } from './api.ts';

type State = 'checking' | 'prompt' | 'asking' | 'denied' | 'off' | 'unsupported';

const EVERY_MS = 15 * 60 * 1000;
/** iPhone: after "Not now", don't show this screen again for 7 days (unless location is already allowed). */
const SKIP_KEY = 'kite.locSkip';
const SKIP_MS = 7 * 24 * 3600 * 1000;
let lastSent = 0;
let started = false;

/** Reads the phone's location once. */
function readPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5 * 60 * 1000 })
  );
}

async function send(pos: GeolocationPosition) {
  lastSent = Date.now();
  await api('/api/location', { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }).catch(() => {});
}

/** While Kite is open, the location is shared again every 15 minutes and whenever the app comes back. */
function keepSharing() {
  if (started) return;
  started = true;
  const again = () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastSent < EVERY_MS) return;
    readPosition().then(send).catch(() => {});
  };
  document.addEventListener('visibilitychange', again);
  setInterval(again, 60 * 1000);
}

/**
 * Full-screen block: Kite cannot be used until the phone shares its location with the system admin.
 * Same style as the notifications screen. There is no skip button.
 */
export default function LocationGate({ onReady, optional = false }: { onReady: () => void; optional?: boolean }) {
  const [state, setState] = useState<State>('checking');

  const share = useCallback(async () => {
    if (!('geolocation' in navigator)) return setState('unsupported');
    setState('asking');
    try {
      const pos = await readPosition();
      await send(pos);
      keepSharing();
      onReady();
    } catch (e) {
      const code = (e as GeolocationPositionError)?.code;
      setState(code === 1 ? 'denied' : 'off');
    }
  }, [onReady]);

  // Already allowed before: share silently and go straight in.
  useEffect(() => {
    const skipped = (() => {
      try {
        return optional && Date.now() - Number(localStorage.getItem(SKIP_KEY) || 0) < SKIP_MS;
      } catch {
        return false;
      }
    })();
    if (!('geolocation' in navigator)) return optional ? onReady() : setState('unsupported');
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (!perms?.query) return skipped ? onReady() : setState('prompt');
    perms
      .query({ name: 'geolocation' as PermissionName })
      .then(p => {
        if (p.state === 'granted') void share();
        else if (skipped) onReady();
        else setState(p.state === 'denied' ? 'denied' : 'prompt');
      })
      .catch(() => (skipped ? onReady() : setState('prompt')));
  }, [share, optional, onReady]);

  // When the person comes back from the phone's settings, try again by itself.
  useEffect(() => {
    if (state !== 'denied' && state !== 'off') return;
    const again = () => {
      if (document.visibilityState === 'visible') void share();
    };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [state, share]);

  const big = 'w-full h-14 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-accent-ink text-base font-bold shadow-lg shadow-cyan-500/25 disabled:opacity-60';
  return (
    <div className="fixed inset-0 z-[200] bg-slate-950 flex items-center justify-center p-4">
      <div className="aspect-square w-[min(92vw,28rem)] max-h-[92dvh] bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl p-6 flex flex-col items-center justify-center text-center overflow-y-auto">
        <div className="w-16 h-16 shrink-0 rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/25">
          <MapPin className="w-8 h-8 text-accent-ink" />
        </div>
        {(state === 'checking' || state === 'asking') && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Checking your location…</h2>
            <p className="mt-2 text-sm text-slate-400">Tap <b>Allow</b> if your phone asks.</p>
          </>
        )}
        {state === 'prompt' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Share your location</h2>
            <p className="mt-2 text-sm text-slate-300">
              To protect your account, Kite shares your phone's location with the <b>system admin</b> while the app is open. It is never shown to other users.
            </p>
            {!optional && <p className="mt-2 text-xs text-slate-400">You must allow this to enter Kite 🪁</p>}
            <button onClick={() => void share()} className={`${big} mt-5`}>Allow location</button>
            <p className="mt-3 text-xs text-slate-500">Tap <b>Allow</b> when your phone asks.</p>
          </>
        )}
        {state === 'denied' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Location is blocked</h2>
            <p className="mt-2 text-sm text-slate-300">Turn it on in your phone to continue:</p>
            <ol className="mt-2 text-left text-xs text-slate-300 space-y-1 list-decimal pl-5">
              <li>Tap the 🔒 / ⓘ icon next to the web address</li>
              <li>Tap <b>Permissions</b> (or Site settings)</li>
              <li>Set <b>Location</b> to <b>Allow</b></li>
              <li>Come back here</li>
            </ol>
            <button onClick={() => void share()} className={`${big} mt-4`}>I turned it on, check again</button>
          </>
        )}
        {state === 'off' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Turn on Location</h2>
            <p className="mt-2 text-sm text-slate-300">Your phone could not find where you are. Switch on <b>Location</b> (GPS) in your phone's quick settings, then try again.</p>
            <button onClick={() => void share()} className={`${big} mt-4`}>Try again</button>
          </>
        )}
        {state === 'unsupported' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Location not available</h2>
            <p className="mt-2 text-sm text-slate-300">This browser cannot share location. Open Kite in Chrome or Safari, or from the Kite icon on your Home screen.</p>
            <button onClick={() => void share()} className={`${big} mt-4`}>Check again</button>
          </>
        )}
        {optional && state !== 'checking' && state !== 'asking' && (
          <button
            onClick={() => {
              try {
                localStorage.setItem(SKIP_KEY, String(Date.now()));
              } catch {
                /* ignore */
              }
              onReady();
            }}
            className="mt-3 text-sm text-slate-400 underline underline-offset-2">
            Not now
          </button>
        )}
      </div>
    </div>
  );
}
