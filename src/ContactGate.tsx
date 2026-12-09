import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from './api.ts';

/**
 * One-time full-screen step for people who signed up before email and mobile were required.
 * Same style as the notifications screen. There is no skip button.
 */
export default function ContactGate({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      await api('/api/contact', { email, mobile });
      onDone();
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };
  const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-cyan-500';
  return (
    <div className="fixed inset-0 z-[200] bg-slate-950 flex items-center justify-center p-4">
      <form onSubmit={save} className="w-[min(92vw,28rem)] max-h-[92dvh] bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl p-6 flex flex-col items-center text-center overflow-y-auto space-y-3">
        <div className="w-16 h-16 shrink-0 rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/25">
          <ShieldCheck className="w-8 h-8 text-accent-ink" />
        </div>
        <h2 className="text-xl font-bold text-white">Add your email and mobile</h2>
        <p className="text-sm text-slate-300">These are used only to confirm it's you if you ever need to reset your password. You must add them to continue 🪁</p>
        <input className={input} type="email" required maxLength={120} placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
        <input className={input} type="tel" inputMode="tel" required maxLength={16} placeholder="Mobile number" value={mobile} onChange={e => setMobile(e.target.value.replace(/[^\d+\s-]/g, ''))} autoComplete="tel" />
        {err && <p role="alert" className="text-xs text-rose-400">{err}</p>}
        <button type="submit" disabled={busy} className="w-full h-12 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-accent-ink text-base font-bold disabled:opacity-60">
          {busy ? 'Saving…' : 'Save and continue'}
        </button>
      </form>
    </div>
  );
}
