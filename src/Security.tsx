import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Download, X } from 'lucide-react';
import { api } from './api.ts';

const card = 'w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-5';
const input = 'w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500';

interface LockInfo {
  at: number;
  label: string;
  place: string;
  requestedAt: number | null;
  code: string | null;
  codeExp: number | null;
  expired: boolean;
  hasEmail: boolean;
}

const when = (t: number) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Shown on the registered phone when the ID was locked by a sign-in from a new device.
 * The person asks for a code here; the admin checks and sends it; the code then shows here (and by email).
 */
export function DeviceAlert({ refreshKey }: { refreshKey: number }) {
  const [l, setL] = useState<LockInfo | null>(null);
  const [hidden, setHidden] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const check = useCallback(() => {
    api<{ lock: LockInfo | null }>('/api/device/pending')
      .then(r => {
        setL(r.lock);
        setHidden(false);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    check();
  }, [check, refreshKey]);
  if (!l || hidden) return null;
  const request = async () => {
    setBusy(true);
    setMsg('');
    try {
      await api('/api/lock/request', l.hasEmail ? {} : { email });
      check();
    } catch (x) {
      setMsg(x instanceof Error ? x.message : 'Could not send the request');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[120] bg-black/70 flex items-center justify-center p-4">
      <div className={card}>
        {l.code ? (
          <>
            <div className="text-center text-4xl mb-2">🔑</div>
            <h3 className="text-base font-bold text-white text-center">Your login code</h3>
            <p className="mt-3 text-center font-mono text-3xl tracking-[0.3em] text-cyan-400 select-all">{l.code}</p>
            <p className="mt-3 text-xs text-slate-300 text-center">
              On your new device, sign in with your User ID and type this code in the <b>Password</b> box. Then choose a new password.
            </p>
            <p className="mt-1 text-[11px] text-slate-500 text-center">Works once, until {when(l.codeExp!)}. Never share it with anyone else.</p>
            <button onClick={() => void navigator.clipboard?.writeText(l.code!)} className="mt-4 w-full h-10 rounded-xl bg-slate-800 text-slate-200 text-sm flex items-center justify-center gap-1">
              <Copy className="w-4 h-4" /> Copy code
            </button>
            <button onClick={() => setHidden(true)} className="mt-2 w-full h-10 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold">Done</button>
          </>
        ) : (
          <>
            <div className="text-center text-4xl mb-2">🔒</div>
            <h3 className="text-base font-bold text-white text-center">Your Kite ID is locked</h3>
            <p className="mt-2 text-sm text-slate-300 text-center">
              Someone tried to open your ID on
              <br />
              <b>{l.label}</b>
              {l.place && <> near {l.place}</>}
              <br />
              at {when(l.at)}
            </p>
            <p className="mt-2 text-xs text-slate-400 text-center">
              Your password was reset for safety. You can keep using Kite on this phone. To sign in on another device, ask the admin for a 6-character code.
            </p>
            {l.expired && <p className="mt-2 text-xs text-amber-400 text-center">Your last code expired. Ask for a new one.</p>}
            {l.requestedAt && !l.expired ? (
              <p className="mt-3 text-sm text-cyan-400 text-center">Request sent {when(l.requestedAt)}. The admin will check and send your code here and to your email.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {!l.hasEmail && <input className={input} type="email" required placeholder="Your email address" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />}
                <button onClick={() => void request()} disabled={busy || (!l.hasEmail && !email.trim())} className="w-full h-11 rounded-xl bg-cyan-500 disabled:opacity-60 text-accent-ink text-sm font-semibold">
                  Request a login code
                </button>
              </div>
            )}
            {msg && <p role="alert" className="mt-2 text-xs text-rose-400 text-center">{msg}</p>}
            <button onClick={() => setHidden(true)} className="mt-2 w-full h-10 rounded-xl bg-slate-800 text-slate-200 text-sm">Later</button>
          </>
        )}
      </div>
    </div>
  );
}

/** After the admin resets a password, the person must choose their own. */
export function ForcePassword({ onDone }: { onDone: () => void }) {
  const [oldP, setOldP] = useState('');
  const [newP, setNewP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('/api/password', { oldPassword: oldP, newPassword: newP });
      onDone();
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Could not change it');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[120] bg-black/80 flex items-center justify-center p-4">
      <form onSubmit={go} className={`${card} space-y-3`}>
        <div className="text-center text-3xl">🔑</div>
        <h3 className="text-base font-bold text-white text-center">Choose your own password</h3>
        <p className="text-xs text-slate-400 text-center">Your password was reset. Type your 6-character login code (or the temporary password from the admin), then pick a new one.</p>
        <input className={input} type="password" required placeholder="Login code or temporary password" value={oldP} onChange={e => setOldP(e.target.value)} autoComplete="current-password" />
        <input className={input} type="password" required minLength={6} placeholder="New password (6+ characters)" value={newP} onChange={e => setNewP(e.target.value)} autoComplete="new-password" />
        {err && <p role="alert" className="text-xs text-rose-400">{err}</p>}
        <button type="submit" disabled={busy} className="w-full h-11 rounded-xl bg-cyan-500 disabled:opacity-60 text-accent-ink text-sm font-semibold">Save new password</button>
      </form>
    </div>
  );
}

interface Row {
  userId: string;
  name: string;
  createdAt: number;
  blocked: boolean;
  phone: string;
  email: string;
  birthday: string;
  lastLogin: number | null;
  lastDevice: string;
  lastPlace: string;
  devices: number;
  waiting: boolean;
  mustChange: boolean;
  lock: { at: number; label: string; place: string; requestedAt: number | null; sentAt: number | null } | null;
  loc: { lat: number; lng: number; acc: number; at: number } | null;
  mobile: string;
  bizEmail: string;
  deviceList: { label: string; at: number }[];
}

const fmt = (t: number | null) => (t ? new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');

/** Admin only: every account in one place, create office accounts, reset passwords and phones. */
export function OfficeAccounts({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [shown, setShown] = useState<{ userId: string; password: string; created?: boolean } | null>(null);
  const [nu, setNu] = useState({ userId: '', name: '', password: '' });
  const [adding, setAdding] = useState(false);
  const [codeFor, setCodeFor] = useState<{ userId: string; name: string; code: string; expires: number; email: string; phone: string } | null>(null);
  const [stats, setStats] = useState<{ total: number; unknown: number; states: { state: string; users: number; active: number; cities: { city: string; users: number }[] }[] } | null>(null);

  const load = useCallback(() => {
    api<{ accounts: Row[] }>('/api/admin/accounts')
      .then(r => setRows(r.accounts))
      .catch(e => setNote(e instanceof Error ? e.message : 'Could not load'));
  }, []);
  useEffect(() => {
    load();
    api<NonNullable<typeof stats>>('/api/admin/stats')
      .then(setStats)
      .catch(() => {});
  }, [load]);

  const reset = async (r: Row) => {
    if (!window.confirm(`Reset the password for ${r.name} (${r.userId})?`)) return;
    try {
      const x = await api<{ password: string }>('/api/admin/reset-password', { userId: r.userId });
      setShown({ userId: r.userId, password: x.password });
      load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not reset');
    }
  };
  const [checking, setChecking] = useState<Row | null>(null);
  const sendCode = async (r: Row) => {
    setChecking(null);
    try {
      const x = await api<{ code: string; expires: number; email: string; phone: string; name: string }>('/api/admin/send-code', { userId: r.userId });
      setCodeFor({ userId: r.userId, ...x });
      load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not make a code');
    }
  };
  const resetDevices = async (r: Row) => {
    if (!window.confirm(`Forget the saved phones of ${r.name}? Their next sign-in becomes the new trusted phone.`)) return;
    try {
      await api('/api/admin/reset-devices', { userId: r.userId });
      setNote(`${r.userId}: saved phones cleared.`);
      load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not clear');
    }
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setNote('');
    try {
      await api('/api/admin/accounts', nu);
      setShown({ userId: nu.userId.toUpperCase(), password: nu.password, created: true });
      setNu({ userId: '', name: '', password: '' });
      setAdding(false);
      load();
    } catch (x) {
      setNote(x instanceof Error ? x.message : 'Could not create');
    }
  };
  const download = () => {
    const head = ['User ID', 'Name', 'Phone', 'Email', 'Birthday', 'Joined', 'Last login', 'Last device', 'Last place', 'Blocked'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [head.map(esc).join(',')].concat(
      rows.map(r => [r.userId, r.name, r.phone, r.email, r.birthday, fmt(r.createdAt), fmt(r.lastLogin), r.lastDevice, r.lastPlace, r.blocked ? 'yes' : 'no'].map(esc).join(','))
    );
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kite-accounts.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const list = rows
    .filter(r => !q.trim() || `${r.userId} ${r.name} ${r.phone} ${r.mobile} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(!!b.lock?.requestedAt && !b.lock?.sentAt) - Number(!!a.lock?.requestedAt && !a.lock?.sentAt));
  const asking = rows.filter(r => r.lock?.requestedAt && !r.lock?.sentAt).length;
  return (
    <div className="fixed inset-0 z-[90] bg-slate-950 flex flex-col">
      <div className="flex items-center gap-2 px-4 h-14 border-b border-slate-800 shrink-0">
        <h2 className="flex-1 text-base font-bold text-white">🗂️ Office accounts</h2>
        <button onClick={download} className="h-9 px-3 rounded-lg bg-slate-800 text-slate-200 text-xs flex items-center gap-1"><Download className="w-4 h-4" /> Download</button>
        <button onClick={onClose} className="w-9 h-9 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <div className="flex gap-2">
          <input className={input} placeholder="Search name, ID, phone…" value={q} onChange={e => setQ(e.target.value)} />
          <button onClick={() => setAdding(a => !a)} className="shrink-0 h-10 px-3 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold">+ New</button>
        </div>
        {adding && (
          <form onSubmit={create} className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
            <input className={input} required placeholder="Name" maxLength={40} value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} />
            <input className={`${input} font-mono uppercase`} required placeholder="User ID (letters/numbers)" maxLength={20} value={nu.userId} onChange={e => setNu({ ...nu, userId: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} />
            <input className={input} required minLength={6} placeholder="Password (you choose)" value={nu.password} onChange={e => setNu({ ...nu, password: e.target.value })} />
            <button type="submit" className="w-full h-10 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold">Create account</button>
          </form>
        )}
        {stats && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
            <h3 className="text-sm font-bold text-white">📍 Where Kite is used</h3>
            <p className="text-[11px] text-slate-400">{stats.total} users in total · by the place of their latest login (state and city, not exact)</p>
            {stats.states.length === 0 && <p className="mt-2 text-xs text-slate-500">No place recorded yet. It fills in as people log in.</p>}
            {stats.states.map(s => (
              <div key={s.state} className="mt-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-white font-semibold">{s.state}</span>
                  <span className="text-cyan-400 text-xs">{s.users} users · {s.active} active this week</span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {s.cities.map(c => (
                    <span key={c.city} className="px-2 py-0.5 rounded-full bg-slate-800 text-[11px] text-slate-300">{c.city} {c.users}</span>
                  ))}
                </div>
              </div>
            ))}
            {stats.unknown > 0 && <p className="mt-2 text-[11px] text-slate-500">{stats.unknown} users have not logged in since this update, so their place is not known yet.</p>}
          </div>
        )}
        {asking > 0 && <p className="text-xs font-semibold text-amber-400">🔑 {asking} {asking === 1 ? 'person is' : 'people are'} waiting for a login code (shown at the top).</p>}
        {note && <p role="status" className="text-xs text-cyan-400">{note}</p>}
        <p className="text-[11px] text-slate-500">{list.length} accounts. Passwords are never stored in readable form, so they cannot be listed. Use Reset password to give someone a new one.</p>
        {list.map(r => (
          <div key={r.userId} className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white truncate">{r.name}</span>
              <span className="text-[11px] font-mono text-cyan-400">{r.userId}</span>
              {r.blocked && <span className="px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-400 text-[10px]">Blocked</span>}
              {r.lock && <span className="px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-400 text-[10px]">🔒 Locked</span>}
              {r.lock?.requestedAt && !r.lock.sentAt && <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-400 text-[10px]">Code requested</span>}
              {r.lock?.sentAt && <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/20 text-cyan-400 text-[10px]">Code sent</span>}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Joined {fmt(r.createdAt)} · Last login {fmt(r.lastLogin)}
              {r.lastDevice && <> · {r.lastDevice}</>}
              {r.lastPlace && <> · {r.lastPlace}</>}
            </p>
            {(r.mobile || r.phone || r.email || r.bizEmail || r.birthday) && <p className="text-[11px] text-slate-400">{[r.mobile && `📱 ${r.mobile}`, r.phone && r.phone !== r.mobile && `Business ${r.phone}`, r.email, r.bizEmail && r.bizEmail !== r.email && `Business ${r.bizEmail}`, r.birthday && `Born ${r.birthday}`].filter(Boolean).join(' · ')}</p>}
            {r.lock && <p className="text-[11px] text-rose-300">Locked {fmt(r.lock.at)}: tried on {r.lock.label}{r.lock.place && ` near ${r.lock.place}`}{r.lock.requestedAt && ` · code asked ${fmt(r.lock.requestedAt)}`}</p>}
            {r.loc ? (
              <p className="text-[11px] text-slate-400">
                📍 Location {fmt(r.loc.at)} (±{r.loc.acc} m) ·{' '}
                <a href={`https://www.google.com/maps?q=${r.loc.lat},${r.loc.lng}`} target="_blank" rel="noreferrer" className="text-cyan-400 underline">Open map</a>
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">📍 No location shared yet</p>
            )}
            <div className="mt-2 flex gap-2">
              <button onClick={() => void reset(r)} className="h-8 px-3 rounded-lg bg-slate-800 text-slate-200 text-xs flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" /> Reset password</button>
              <button onClick={() => void resetDevices(r)} className="h-8 px-3 rounded-lg bg-slate-800 text-slate-200 text-xs">Reset phones ({r.devices})</button>
            </div>
            <button onClick={() => setChecking(r)} className={`mt-2 w-full h-8 rounded-lg text-xs font-semibold ${r.lock?.requestedAt && !r.lock.sentAt ? 'bg-amber-500 text-accent-ink' : 'bg-slate-800 text-slate-200'}`}>🔑 Send login code</button>
          </div>
        ))}
      </div>
      {checking && (
        <div className="fixed inset-0 z-[130] bg-black/70 flex items-center justify-center p-4" onClick={() => setChecking(null)}>
          <div className={`${card} max-h-[90dvh] overflow-y-auto`} onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-white text-center">Check before sending a code</h3>
            <p className="text-center text-sm text-white mt-1">{checking.name}</p>
            <p className="text-center font-mono text-xs text-cyan-400">{checking.userId}</p>
            <div className="mt-3 space-y-2 text-xs">
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5">
                <p className="text-slate-500">📱 Mobile</p>
                <p className="text-white">{checking.mobile || <span className="text-amber-400">Not added yet</span>}</p>
                {checking.phone && checking.phone !== checking.mobile && <p className="text-slate-400">Business phone: {checking.phone}</p>}
              </div>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5">
                <p className="text-slate-500">✉️ Email</p>
                <p className="text-white break-all">{checking.email || <span className="text-amber-400">Not added yet</span>}</p>
              </div>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5">
                <p className="text-slate-500">📲 Registered devices ({checking.deviceList.length})</p>
                {checking.deviceList.length === 0 ? (
                  <p className="text-slate-400">None. Their next sign-in becomes the registered device.</p>
                ) : (
                  checking.deviceList.map((d, i) => (
                    <p key={i} className="text-white">
                      {d.label}
                      {d.at > 0 && <span className="text-slate-400"> · since {fmt(d.at)}</span>}
                    </p>
                  ))
                )}
              </div>
              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5">
                <p className="text-slate-500">📍 Last location</p>
                {checking.loc ? (
                  <p className="text-white">
                    {fmt(checking.loc.at)} (±{checking.loc.acc} m) ·{' '}
                    <a href={`https://www.google.com/maps?q=${checking.loc.lat},${checking.loc.lng}`} target="_blank" rel="noreferrer" className="text-cyan-400 underline">Open map</a>
                  </p>
                ) : (
                  <p className="text-amber-400">Not shared yet</p>
                )}
                {checking.lastPlace && <p className="text-slate-400">Last login: {checking.lastDevice} near {checking.lastPlace}, {fmt(checking.lastLogin)}</p>}
              </div>
              {checking.lock && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-2.5">
                  <p className="text-rose-300">🔒 New-device attempt</p>
                  <p className="text-white">{checking.lock.label}{checking.lock.place && ` near ${checking.lock.place}`}</p>
                  <p className="text-slate-400">{fmt(checking.lock.at)}{checking.lock.requestedAt && ` · code asked ${fmt(checking.lock.requestedAt)}`}</p>
                </div>
              )}
            </div>
            <p className="mt-3 text-[11px] text-amber-400 text-center">Call or message the person on the mobile number above to confirm. Sending a code resets their password.</p>
            <div className="mt-3 flex gap-2">
              <button onClick={() => setChecking(null)} className="flex-1 h-11 rounded-xl bg-slate-800 text-slate-200 text-sm">Cancel</button>
              <button onClick={() => void sendCode(checking)} className="flex-1 h-11 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold">Confirm and send</button>
            </div>
          </div>
        </div>
      )}
      {codeFor && (
        <div className="fixed inset-0 z-[130] bg-black/70 flex items-center justify-center p-4" onClick={() => setCodeFor(null)}>
          <div className={card} onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-white text-center">Login code for {codeFor.name}</h3>
            <p className="text-center font-mono text-sm text-cyan-400">{codeFor.userId}</p>
            <p className="mt-3 text-center font-mono text-3xl tracking-[0.3em] text-white select-all">{codeFor.code}</p>
            <p className="mt-2 text-[11px] text-slate-400 text-center">It is already showing on their registered phone. Works once, until {fmt(codeFor.expires)}.</p>
            {(() => {
              const text = `Your KiteChat login code is ${codeFor.code}. Sign in with User ID ${codeFor.userId} and type this code as the password, then choose a new password. It works for 24 hours. Do not share it.`;
              return (
                <div className="mt-3 space-y-2">
                  {codeFor.email ? (
                    <a href={`mailto:${codeFor.email}?subject=${encodeURIComponent('Your KiteChat login code')}&body=${encodeURIComponent(text)}`} className="w-full h-10 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold flex items-center justify-center">✉️ Email to {codeFor.email}</a>
                  ) : (
                    <p className="text-[11px] text-amber-400 text-center">No email saved for this person.</p>
                  )}
                  {codeFor.phone && (
                    <a href={`sms:${codeFor.phone}?body=${encodeURIComponent(text)}`} className="w-full h-10 rounded-xl bg-slate-800 text-slate-200 text-sm flex items-center justify-center">💬 SMS to {codeFor.phone}</a>
                  )}
                  <button onClick={() => void navigator.clipboard?.writeText(text)} className="w-full h-10 rounded-xl bg-slate-800 text-slate-200 text-sm flex items-center justify-center gap-1"><Copy className="w-4 h-4" /> Copy message</button>
                </div>
              );
            })()}
            <button onClick={() => setCodeFor(null)} className="mt-2 w-full h-10 rounded-xl bg-slate-800 text-slate-300 text-sm">Close</button>
          </div>
        </div>
      )}
      {shown && (
        <div className="fixed inset-0 z-[130] bg-black/70 flex items-center justify-center p-4" onClick={() => setShown(null)}>
          <div className={card} onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-white text-center">{shown.created ? 'Account created' : 'New temporary password'}</h3>
            <p className="mt-3 text-center text-xs text-slate-400">User ID</p>
            <p className="text-center font-mono text-lg text-cyan-400">{shown.userId}</p>
            <p className="mt-2 text-center text-xs text-slate-400">Password</p>
            <p className="text-center font-mono text-2xl tracking-widest text-white select-all">{shown.password}</p>
            <p className="mt-3 text-[11px] text-amber-400 text-center">Write it down now. It is shown only once and cannot be viewed again.</p>
            <button
              onClick={() => void navigator.clipboard?.writeText(`User ID: ${shown.userId}\nPassword: ${shown.password}`)}
              className="mt-3 w-full h-10 rounded-xl bg-slate-800 text-slate-200 text-sm flex items-center justify-center gap-1"
            >
              <Copy className="w-4 h-4" /> Copy
            </button>
            <button onClick={() => setShown(null)} className="mt-2 w-full h-10 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold">Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
