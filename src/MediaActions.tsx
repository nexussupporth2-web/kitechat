import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, Send, Share2, Trash2, X } from 'lucide-react';
import { api } from './api.ts';
import ShareSheet from './ShareSheet.tsx';

interface PostInfo {
  mine: string | null;
  total: number;
  commentCount: number;
}
interface Comment {
  id: string;
  name: string;
  text: string;
  canDelete: boolean;
}

/** Bottom bar for a photo or video opened full screen: like and comment on the left, share on the right. */
export default function MediaActions({ postId, lift = false }: { postId: string; lift?: boolean }) {
  const [info, setInfo] = useState<PostInfo | null>(null);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState('');
  const [share, setShare] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await api<{ post: PostInfo }>(`/api/network/posts/${postId}`);
      setInfo(r.post);
    } catch {
      setInfo(null);
    }
  }, [postId]);
  useEffect(() => {
    void load();
  }, [load]);

  const loadComments = async () => {
    try {
      const r = await api<{ comments: Comment[] }>(`/api/network/posts/${postId}/comments`);
      setComments(r.comments);
    } catch {
      /* ignore */
    }
  };

  const like = async () => {
    if (!info) return;
    const next = info.mine ? null : '❤️';
    setInfo({ ...info, mine: next, total: Math.max(0, info.total + (next ? 1 : -1)) });
    try {
      await api(`/api/network/posts/${postId}/react`, { emoji: next });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      void load();
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setError('');
    try {
      await api(`/api/network/posts/${postId}/comments`, { text: t });
      setText('');
      await loadComments();
      await load();
    } catch (x) {
      setError(x instanceof Error ? x.message : 'Could not comment');
    }
  };

  const del = async (id: string) => {
    try {
      await api(`/api/network/posts/${postId}/comments/${id}`, undefined, 'DELETE');
      await loadComments();
      await load();
    } catch {
      /* ignore */
    }
  };

  if (!info) return null;
  const btn = 'flex items-center gap-1.5 text-fixed-white';
  return (
    <>
      <div className={`absolute inset-x-0 px-5 pt-10 pb-6 ${lift ? 'bottom-14' : 'bottom-0'} bg-gradient-to-t from-black/70 to-transparent flex items-center gap-6`} onClick={e => e.stopPropagation()}>
        <button onClick={() => void like()} className={btn} aria-label="Like">
          <span className="text-3xl leading-none">{info.mine ?? '🤍'}</span>
          {info.total > 0 && <span className="text-sm font-semibold">{info.total}</span>}
        </button>
        <button
          onClick={() => {
            setShowComments(true);
            void loadComments();
          }}
          className={btn}
          aria-label="Comments"
        >
          <MessageCircle className="w-7 h-7" />
          {info.commentCount > 0 && <span className="text-sm font-semibold">{info.commentCount}</span>}
        </button>
        <button onClick={() => setShare(true)} className={`${btn} ml-auto`} aria-label="Share">
          <Share2 className="w-7 h-7" />
        </button>
      </div>

      {showComments && (
        <div className="fixed inset-0 z-[65] bg-black/50 flex items-end justify-center" onClick={e => { e.stopPropagation(); setShowComments(false); }}>
          <div className="w-full max-w-md max-h-[70dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-t-3xl p-4 pb-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-white">Comments</h4>
              <button onClick={() => setShowComments(false)} className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3">
              {comments.length === 0 && <p className="text-xs text-slate-500">No comments yet.</p>}
              {comments.map(c => (
                <div key={c.id} className="flex items-start gap-2 text-sm">
                  <div className="min-w-0 flex-1 break-words">
                    <span className="font-semibold text-white">{c.name}</span> <span className="text-slate-300">{c.text}</span>
                  </div>
                  {c.canDelete && (
                    <button onClick={() => void del(c.id)} className="text-slate-500 hover:text-rose-400" aria-label="Delete comment"><Trash2 className="w-4 h-4" /></button>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={send} className="mt-4 flex gap-2">
              <input value={text} onChange={e => setText(e.target.value.slice(0, 300))} placeholder="Add a comment…" className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500" />
              <button type="submit" disabled={!text.trim()} className="w-10 h-10 rounded-xl bg-cyan-500 disabled:opacity-50 text-accent-ink flex items-center justify-center" aria-label="Send comment"><Send className="w-4 h-4" /></button>
            </form>
            {error && <p role="alert" className="mt-2 text-xs text-rose-400">{error}</p>}
          </div>
        </div>
      )}
      {share && <ShareSheet postId={postId} onClose={() => setShare(false)} />}
    </>
  );
}
