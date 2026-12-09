import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { api } from './api.ts';
import Avatar from './Avatar.tsx';

interface Friend {
  userId: string;
  name: string;
  avatar: string;
  photoUrl: string | null;
}

/** Pick friends to send a photo or video to. They get it under "Received" in Stories & Reels. */
export default function ShareSheet({ postId, onClose }: { postId: string; onClose: () => void }) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ friends: Friend[] }>('/api/friends')
      .then(r => setFriends(r.friends.filter(f => !(f as { isAdmin?: boolean }).isAdmin)))
      .catch(() => setFriends([]));
  }, []);

  const send = async (f: Friend) => {
    setBusy(f.userId);
    setError('');
    try {
      await api(`/api/network/posts/${postId}/share`, { userId: f.userId });
      setSent(s => ({ ...s, [f.userId]: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not share');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="w-full max-w-sm max-h-[75dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-4 pb-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-white">Share with…</h4>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <p className="mt-1 mb-3 text-[11px] text-slate-400">Your friend will find it under Received in Stories &amp; Reels.</p>
        {friends === null ? (
          <p className="text-xs text-slate-500">Loading…</p>
        ) : friends.length === 0 ? (
          <p className="text-xs text-slate-500">You have no friends to share with yet.</p>
        ) : (
          friends.map(f => (
            <div key={f.userId} className="flex items-center gap-3 px-1 py-2">
              <Avatar avatar={f.avatar} photoUrl={f.photoUrl} />
              <span className="flex-1 min-w-0 truncate text-sm text-white">{f.name}</span>
              <button
                onClick={() => void send(f)}
                disabled={busy === f.userId || sent[f.userId]}
                className={`px-4 h-9 rounded-xl text-sm font-semibold flex items-center gap-1 ${sent[f.userId] ? 'bg-slate-700 text-slate-300' : 'bg-cyan-500 text-accent-ink'}`}
              >
                {sent[f.userId] ? <><Check className="w-4 h-4" /> Sent</> : busy === f.userId ? '…' : 'Send'}
              </button>
            </div>
          ))
        )}
        {error && <p role="alert" className="mt-2 text-xs text-rose-400">{error}</p>}
      </div>
    </div>
  );
}
