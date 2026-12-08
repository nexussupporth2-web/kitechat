import { useEffect } from 'react';
import { BellRing } from 'lucide-react';

type State = NotificationPermission | 'unsupported';

/**
 * Full-screen block: Kite cannot be used until notifications are on.
 * A big square card in the middle. There is no skip button.
 */
export default function NotificationGate({ state, onEnable, onRecheck }: { state: State; onEnable: () => void; onRecheck: () => void }) {
  // When the person comes back from the phone's settings, check again by itself.
  useEffect(() => {
    const again = () => onRecheck();
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, [onRecheck]);

  const big = 'w-full h-14 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-accent-ink text-base font-bold shadow-lg shadow-cyan-500/25';
  return (
    <div className="fixed inset-0 z-[200] bg-slate-950 flex items-center justify-center p-4">
      <div className="aspect-square w-[min(92vw,28rem)] max-h-[92dvh] bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl p-6 flex flex-col items-center justify-center text-center overflow-y-auto">
        <div className="w-16 h-16 shrink-0 rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/25">
          <BellRing className="w-8 h-8 text-accent-ink" />
        </div>
        {state === 'default' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Turn on notifications</h2>
            <p className="mt-2 text-sm text-slate-300">Kite needs notifications so you never miss a message or a call. You must switch them on to enter Kite 🪁</p>
            <button onClick={onEnable} className={`${big} mt-5`}>Switch on notifications</button>
            <p className="mt-3 text-xs text-slate-500">Tap <b>Allow</b> when your phone asks.</p>
          </>
        )}
        {state === 'denied' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">Notifications are blocked</h2>
            <p className="mt-2 text-sm text-slate-300">Turn them on in your phone to continue:</p>
            <ol className="mt-2 text-left text-xs text-slate-300 space-y-1 list-decimal pl-5">
              <li>Tap the 🔒 / ⓘ icon next to the web address</li>
              <li>Tap <b>Permissions</b> (or Site settings)</li>
              <li>Set <b>Notifications</b> to <b>Allow</b></li>
              <li>Come back here</li>
            </ol>
            <button onClick={onRecheck} className={`${big} mt-4`}>I turned it on, check again</button>
          </>
        )}
        {state === 'unsupported' && (
          <>
            <h2 className="mt-4 text-xl font-bold text-white">One more step</h2>
            <p className="mt-2 text-sm text-slate-300">This browser cannot show Kite notifications yet. Install Kite on your Home screen:</p>
            <ol className="mt-2 text-left text-xs text-slate-300 space-y-1 list-decimal pl-5">
              <li><b>iPhone:</b> tap Share, then <b>Add to Home Screen</b></li>
              <li><b>Android:</b> open Chrome menu, then <b>Add to Home screen</b></li>
              <li>Open Kite from the new icon</li>
            </ol>
            <button onClick={onRecheck} className={`${big} mt-4`}>Check again</button>
          </>
        )}
      </div>
    </div>
  );
}
