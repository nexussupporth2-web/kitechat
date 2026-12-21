import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from './api.ts';
import { enableNotifications, registerSW, subscribePush } from './notify.ts';

/** True only when Kite is open as its own Home Screen app (not inside Safari or another app). */
export function openAsOwnApp(): boolean {
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/** The iOS version from the browser, e.g. 17.4 (0 when not an iPhone/iPad). */
function iosVersion(): number {
  const m = navigator.userAgent.match(/OS (\d+)[_.](\d+)/);
  return m && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? Number(`${m[1]}.${m[2].padStart(2, '0')}`) : 0;
}

type Row = { label: string; ok: boolean | null; note: string };

/**
 * "Alert check": shows step by step why message alerts do or don't work on this phone,
 * with a test alert. Opened by tapping the version text at the bottom of the menu.
 */
export default function AlertCheck({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const check = useCallback(async () => {
    const out: Row[] = [];
    const ios = iosVersion();
    const own = openAsOwnApp();
    out.push({
      label: 'Opened as its own app',
      ok: own,
      note: own ? 'Opened from the Kite icon.' : 'Kite is open inside Safari or another app. Open it from the Kite icon on the Home Screen.'
    });
    if (ios) {
      const ok = ios >= 16.04;
      out.push({ label: 'iPhone supports web alerts', ok, note: `iOS ${String(ios).replace(/\.0?/, '.')}${ok ? '' : ' (needs 16.4 or newer)'}` });
    }
    const hasApi = typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
    out.push({ label: 'Alerts available here', ok: hasApi, note: hasApi ? 'Yes' : 'Not in this window. On iPhone this only works when opened from the Kite icon.' });
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    out.push({
      label: 'Alert permission',
      ok: perm === 'granted' ? true : perm === 'default' ? null : false,
      note:
        perm === 'granted'
          ? 'Allowed'
          : perm === 'default'
            ? 'Not asked yet. Tap "Turn on alerts" below.'
            : perm === 'denied'
              ? 'Blocked. iPhone Settings → Notifications → Kite → Allow Notifications.'
              : 'Not available'
    });
    let sub = false;
    let sw = false;
    try {
      const r = await navigator.serviceWorker?.getRegistration();
      sw = !!r?.active;
      sub = !!(await r?.pushManager?.getSubscription());
    } catch {
      /* ignore */
    }
    out.push({ label: 'Background helper running', ok: sw, note: sw ? 'Yes' : 'Not running yet. Close Kite fully and open it again from the icon.' });
    let key = false;
    try {
      key = !!(await api<{ key: string | null }>('/api/push/key')).key;
    } catch {
      /* ignore */
    }
    out.push({ label: 'Kite server ready to send alerts', ok: key, note: key ? 'Yes' : 'The server has no alert keys set up. Tell the admin.' });
    out.push({ label: 'This phone registered for alerts', ok: sub, note: sub ? 'Yes' : perm === 'granted' ? 'Not yet. Tap "Fix registration" below.' : 'Turn on alerts first.' });
    setRows(out);
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  const turnOn = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await enableNotifications();
      setMsg(r === 'granted' ? 'Alerts allowed.' : r === 'denied' ? 'Alerts were blocked. Allow them in iPhone Settings → Notifications → Kite.' : 'This window cannot show alerts. Open Kite from its icon.');
    } finally {
      setBusy(false);
      setTimeout(() => void check(), 1500);
    }
  };
  const fix = async () => {
    setBusy(true);
    setMsg('');
    await registerSW();
    await subscribePush();
    setBusy(false);
    void check();
  };
  const test = async () => {
    setBusy(true);
    setMsg('');
    try {
      await api('/api/push/test', {});
      setMsg('Test alert sent. Lock the phone or go to the Home Screen: it should arrive within a few seconds.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not send a test alert');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[150] bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-3xl p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-bold text-white">🔔 Alert check</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2">
          {rows.length === 0 && <p className="text-xs text-slate-400">Checking…</p>}
          {rows.map(r => (
            <div key={r.label} className="flex gap-2 rounded-xl bg-slate-950 border border-slate-800 p-2.5">
              <span className="text-base leading-5">{r.ok === true ? '✅' : r.ok === false ? '❌' : '⚪'}</span>
              <span className="min-w-0">
                <span className="block text-sm text-white">{r.label}</span>
                <span className="block text-[11px] text-slate-400">{r.note}</span>
              </span>
            </div>
          ))}
        </div>
        {msg && <p className="mt-3 text-xs text-cyan-300">{msg}</p>}
        <div className="mt-4 space-y-2">
          {perm === 'default' && (
            <button disabled={busy} onClick={() => void turnOn()} className="w-full h-10 rounded-xl bg-cyan-500 disabled:opacity-60 text-accent-ink text-sm font-semibold">
              Turn on alerts
            </button>
          )}
          {perm === 'granted' && (
            <>
              <button disabled={busy} onClick={() => void fix()} className="w-full h-10 rounded-xl bg-slate-800 disabled:opacity-60 text-slate-200 text-sm">
                Fix registration
              </button>
              <button disabled={busy} onClick={() => void test()} className="w-full h-10 rounded-xl bg-cyan-500 disabled:opacity-60 text-accent-ink text-sm font-semibold">
                Send test alert
              </button>
            </>
          )}
          <button onClick={() => void check()} className="w-full h-10 rounded-xl bg-slate-800 text-slate-300 text-sm">
            Check again
          </button>
        </div>
        <p className="mt-3 text-[10px] text-slate-500 text-center break-all">{navigator.userAgent}</p>
      </div>
    </div>
  );
}
