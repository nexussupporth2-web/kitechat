import { api } from './api.ts';

// Personalise settings (theme, font, sounds, message colours, wallpaper strength, translation choices) are kept
// on the phone, but iPhone Safari often wipes that storage. So they are also kept with the account and put back
// when Kite opens. Only "kite-…" settings are copied; the login and device keys are never sent.

const isSetting = (k: string) => /^kite-[a-z0-9-]{1,80}$/i.test(k);
const RELOADED = 'kite.settingsRestored';

function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && isSetting(k)) {
        const v = localStorage.getItem(k);
        if (v != null && v.length <= 4000) out[k] = v;
      }
    }
  } catch {
    /* storage not available */
  }
  return out;
}

let started = false;

/** Call once after sign-in: brings saved settings back, then keeps the account copy up to date. */
export async function startSettingsSync() {
  if (started) return;
  started = true;
  let server: Record<string, string> = {};
  try {
    server = (await api<{ settings: Record<string, string> }>('/api/settings')).settings ?? {};
  } catch {
    return; // older server: keep using the phone's own storage only
  }
  const local = snapshot();
  let changed = false;
  try {
    for (const [k, v] of Object.entries(server)) {
      if (isSetting(k) && local[k] !== v) {
        localStorage.setItem(k, v);
        changed = true;
      }
    }
  } catch {
    /* storage not available */
  }
  // The phone had lost its settings: reload once so every screen picks them up.
  if (changed) {
    let already = false;
    try {
      already = sessionStorage.getItem(RELOADED) === '1';
      sessionStorage.setItem(RELOADED, '1');
    } catch {
      /* ignore */
    }
    if (!already) {
      window.location.reload();
      return;
    }
  }
  // From now on, send any change to the account (checked every few seconds and when the app is closed).
  let last = JSON.stringify(snapshot());
  if (JSON.stringify(server) !== last) void api('/api/settings', { settings: JSON.parse(last) }).catch(() => {});
  const check = () => {
    const now = JSON.stringify(snapshot());
    if (now === last) return;
    last = now;
    void api('/api/settings', { settings: JSON.parse(now) }).catch(() => {});
  };
  setInterval(check, 4000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && check());
}
