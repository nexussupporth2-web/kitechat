import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Bold, Code, Copy, CornerUpLeft, Download, FileText, Forward, Italic, Languages, MapPin, Pencil, Plus, Trash2, MessageSquare, Paperclip, UserRound, Phone, Pin, Strikethrough, Video, X } from 'lucide-react';
import Avatar from './Avatar.tsx';
import KiteIcon from './KiteIcon.tsx';
import { api, formatBytes } from './api.ts';
import { isIOS, isPhotoFile, isVideoFile, shareBlob, shareViewUrl } from './media.ts';
import { formatMessage } from './format.tsx';
import { loadWallOpacity, onWallOpacityChange, wallpaperBackground } from './wallpaper.ts';
import { LANGUAGES, getChatLang, setChatLang, translateText } from './translate.ts';
import { ensureFont, FONTS, seeingStyles } from './prefs.ts';
import { phaseLabel, type Phase, type ProgressFn } from './media.ts';
import type { ChatMessage, Friend } from './types.ts';

const EMOJIS = ['👍', '❤️', '😂', '🔥', '👏'];

/** Shared locations and contact cards travel as plain text, so they also work in forwards and older apps. */
const LOC_RE = /^📍 Location\nhttps:\/\/www\.google\.com\/maps\?q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/;
const CONTACT_RE = /^👤 Contact: (.+)\nKite ID: ([A-Z0-9_]{3,20})$/;
export const locationText = (lat: number, lng: number) => `📍 Location\nhttps://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
export const contactText = (name: string, userId: string) => `👤 Contact: ${name}\nKite ID: ${userId}`;
const isCard = (t: string) => LOC_RE.test(t) || CONTACT_RE.test(t);

interface Props {
  me: string;
  friend: Friend;
  messages: ChatMessage[];
  friendTyping: boolean;
  callDisabled: boolean;
  callHint: string;
  filesEnabled: boolean;
  onSendFile: (file: File, onProgress: ProgressFn) => Promise<void>;
  onDownload: (fileId: string) => Promise<void>;
  onSend: (text: string, replyTo?: string) => void;
  onEdit: (messageId: string, text: string) => void;
  onDelete: (messageId: string, scope: 'me' | 'all') => void;
  /** Send a copy of a text message to another friend. */
  onForward: (friendId: string, text: string) => void;
  forwardTargets: Friend[];
  onTyping: (isTyping: boolean) => void;
  onReact: (messageId: string, emoji: string) => void;
  /** Pin or unpin a message. Returns an error text, or null when it worked. */
  onPin: (messageId: string, pinned: boolean) => Promise<string | null>;
  onCall: (type: 'audio' | 'video') => void;
  onBack: () => void;
  onOpenProfile: () => void;
  wallpaperUrl: string;
  /** Only the admin can write in System Broadcast. */
  readOnly?: boolean;
  /** Contact cards: open the chat with this person, or send them a friend request. */
  onOpenContact?: (userId: string) => void;
  onAddContact?: (userId: string) => Promise<string | null>;
}

/** A photo sent in the chat, shown as a picture. Tap to open it full screen. */
function PhotoPreview({ id, onOpen }: { id: string; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    shareViewUrl(id)
      .then(v => {
        if (!live) return;
        setUrl(v.url);
        // On iPhone, get the photo ready now so Save opens the share sheet on the first tap.
        if (isIOS()) void shareBlob(id).catch(() => {});
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id]);
  if (failed) return null;
  return (
    <button
      type="button"
      onClick={e => {
        e.stopPropagation();
        if (url) onOpen(url);
      }}
      className="block mb-2 overflow-hidden rounded-xl bg-slate-900/70 border border-slate-700"
      aria-label="Open photo"
    >
      {url ? (
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} className="block max-w-[15rem] max-h-[20rem] w-auto h-auto object-cover" />
      ) : (
        <div className="w-[15rem] h-40 flex items-center justify-center text-[11px] text-slate-400">Loading photo…</div>
      )}
    </button>
  );
}

/**
 * A video sent in the chat: shows its first frame with a play button. Only the first frame is loaded here;
 * the full video downloads when it is tapped and plays full screen.
 */
function VideoPreview({ id, onOpen }: { id: string; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    shareViewUrl(id)
      .then(v => live && setUrl(v.url))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id]);
  if (failed) return null;
  return (
    <button
      type="button"
      onClick={e => {
        e.stopPropagation();
        if (url) onOpen(url);
      }}
      className="relative block mb-2 overflow-hidden rounded-xl bg-slate-900/70 border border-slate-700 w-[15rem] h-40"
      aria-label="Play video"
    >
      {url && (
        // "#t=0.1" makes iPhones show the first frame instead of a black box.
        <video src={`${url}#t=0.1`} preload="metadata" muted playsInline onError={() => setFailed(true)} className="absolute inset-0 w-full h-full object-cover pointer-events-none" />
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="w-14 h-14 rounded-full bg-black/60 border border-white/40 flex items-center justify-center text-white text-2xl pl-1">▶</span>
      </span>
      {!url && <span className="absolute bottom-2 left-0 right-0 text-center text-[11px] text-slate-400">Loading video…</span>}
    </button>
  );
}

export default function Chat({ me, friend, messages, friendTyping, callDisabled, callHint, filesEnabled, onSendFile, onDownload, onSend, onEdit, onDelete, onForward, forwardTargets, onTyping, onReact, onPin, onCall, onBack, onOpenProfile, wallpaperUrl, readOnly, onOpenContact, onAddContact }: Props) {
  const [input, setInput] = useState('');
  const [progress, setProgress] = useState<{ phase: Phase; p: number } | null>(null);
  const [fileError, setFileError] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The + menu: share my location, or a contact card for any User ID.
  const [plusOpen, setPlusOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactId, setContactId] = useState('');
  const [contactErr, setContactErr] = useState('');
  const [plusBusy, setPlusBusy] = useState(false);
  const [cardNote, setCardNote] = useState('');
  const sendLocation = () => {
    setPlusBusy(true);
    setFileError('');
    if (!('geolocation' in navigator)) {
      setPlusBusy(false);
      setPlusOpen(false);
      return setFileError('This phone cannot share its location.');
    }
    navigator.geolocation.getCurrentPosition(
      pos => {
        onSend(locationText(pos.coords.latitude, pos.coords.longitude));
        setPlusBusy(false);
        setPlusOpen(false);
      },
      e => {
        setPlusBusy(false);
        setPlusOpen(false);
        setFileError(e.code === 1 ? 'Location is blocked for Kite. Allow it in your browser settings.' : 'Could not find your location. Turn on Location (GPS) and try again.');
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }
    );
  };
  const sendContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactErr('');
    setPlusBusy(true);
    try {
      const r = await api<{ user: { userId: string; name: string } }>(`/api/lookup?id=${encodeURIComponent(contactId.trim())}`);
      onSend(contactText(r.user.name.replace(/\n/g, ' '), r.user.userId));
      setContactOpen(false);
      setContactId('');
    } catch (x) {
      setContactErr(x instanceof Error ? x.message : 'Could not find this User ID');
    } finally {
      setPlusBusy(false);
    }
  };
  const isFriend = (id: string) => id === friend.userId || forwardTargets.some(f => f.userId === id);
  const [wallOpacity, setWallOpacity] = useState(loadWallOpacity);
  // How this friend chose to show their messages (only if they share it and I choose to see it).
  const fs = seeingStyles() ? friend.style : undefined;
  useEffect(() => {
    if (fs?.font) ensureFont(fs.font);
  }, [fs?.font]);
  const fsStyle: React.CSSProperties = fs
    ? {
        ...(fs.color ? { color: fs.color } : {}),
        ...(fs.font ? { fontFamily: FONTS.find(f => f.id === fs.font)?.family } : {}),
        ...(fs.accent ? { borderLeft: `3px solid ${fs.accent}`, paddingLeft: '0.6rem' } : {})
      }
    : {};
  useEffect(() => onWallOpacityChange(setWallOpacity), []);

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileError('');
    setProgress({ phase: 'compressing', p: 0 });
    try {
      await onSendFile(file, (phase, p) => setProgress({ phase, p }));
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not send the file');
    } finally {
      setProgress(null);
    }
  };

  const download = async (id: string) => {
    setFileError('');
    setDownloading(id);
    try {
      await onDownload(id);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(null);
    }
  };
  const [viewing, setViewing] = useState<{ id: string; url: string; video?: boolean } | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [pickerTop, setPickerTop] = useState(80);
  // Long-press menu: Copy, Reply, Forward, Edit, Delete.
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menuNote, setMenuNote] = useState('');
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const pressFired = useRef(false);
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  const startPress = (e: React.PointerEvent, msg: ChatMessage) => {
    pressFired.current = false;
    pressStart.current = { x: e.clientX, y: e.clientY };
    cancelPress();
    pressTimer.current = setTimeout(() => {
      pressFired.current = true;
      try {
        navigator.vibrate?.(15);
      } catch {
        /* ignore */
      }
      setPickerFor(null);
      setDeleting(false);
      setMenuFor(msg);
    }, 500);
  };
  const movePress = (e: React.PointerEvent) => {
    const s = pressStart.current;
    if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancelPress();
  };
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const t = document.createElement('textarea');
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setMenuNote('Copied');
    setTimeout(() => setMenuNote(''), 1500);
  };
  // Translating friend's messages into a language chosen for this chat.
  const [lang, setLang] = useState(() => getChatLang(friend.userId));
  const [langOpen, setLangOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [translated, setTranslated] = useState<Record<string, string>>({});
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [transNote, setTransNote] = useState('');
  const chooseLang = (code: string) => {
    setLang(code);
    setChatLang(friend.userId, code);
    setTranslated({});
    setShowOriginal({});
    setTransNote('');
    setLangOpen(false);
  };
  const [pinNote, setPinNote] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const convo = useMemo(
    () => messages.filter(m => (m.senderId === friend.userId || m.recipientId === friend.userId) && !m.hiddenFor?.includes(me)),
    [messages, friend.userId, me]
  );

  useEffect(() => {
    if (!lang) return;
    let stop = false;
    (async () => {
      for (const m of convo) {
        if (stop) return;
        if (m.senderId === me || m.file || !m.message || isCard(m.message) || translated[m.id] !== undefined) continue;
        try {
          const t = await translateText(m.id, m.message, lang);
          if (stop) return;
          setTranslated(p => ({ ...p, [m.id]: t }));
          setTransNote('');
        } catch (e) {
          if (stop) return;
          setTranslated(p => ({ ...p, [m.id]: '' }));
          setTransNote(e instanceof Error ? e.message : 'Could not translate');
        }
      }
    })();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, convo]);

  const pinned = useMemo(() => convo.filter(m => m.pinned).slice(-3), [convo]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [convo.length, friendTyping]);

  const stopTyping = () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = null;
    onTyping(false);
  };

  const taRef = useRef<HTMLTextAreaElement>(null);
  const [hasSel, setHasSel] = useState(false);
  const grow = () => {
    const t = taRef.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 150) + 'px';
  };
  useEffect(grow, [input]);

  /** Wraps the selected words in a formatting symbol (no typing of symbols needed). */
  const format = (mark: string) => {
    const t = taRef.current;
    if (!t) return;
    const a = t.selectionStart;
    const b = t.selectionEnd;
    if (a === b) return;
    const sel = input.slice(a, b);
    const next = input.slice(0, a) + mark + sel + mark + input.slice(b);
    if (next.length > 2000) return;
    setInput(next);
    requestAnimationFrame(() => {
      t.focus();
      t.setSelectionRange(a + mark.length, b + mark.length);
      setHasSel(true);
    });
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    if (!e.target.value) return stopTyping();
    if (!typingTimer.current) onTyping(true);
    else clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 2000);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text) return;
    if (editing) {
      if (text !== editing.message) onEdit(editing.id, text);
      setEditing(null);
    } else {
      onSend(text, replyingTo?.id);
      setReplyingTo(null);
    }
    setInput('');
    setHasSel(false);
    stopTyping();
  };

  const fmtBtn = 'w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center justify-center border border-slate-700';

  const dot = (on: boolean) => `w-1.5 h-1.5 rounded-full ${on ? 'bg-emerald-500' : 'bg-slate-700'}`;
  const iconBtn =
    'w-10 h-10 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-accent-ink flex items-center justify-center transition-colors shadow-lg shadow-emerald-600/20';

  return (
    <div className="flex-1 flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-3 sm:px-6 py-3 border-b border-slate-800 bg-slate-900/60">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onBack} className="md:hidden w-9 h-9 rounded-full hover:bg-slate-800 flex items-center justify-center text-slate-300" aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <button onClick={onOpenProfile} className="flex items-center gap-3 min-w-0 text-left" aria-label={`Open ${friend.name}'s profile`}>
          <Avatar avatar={friend.avatar} photoUrl={friend.photoUrl} />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">{friend.name}</h3>
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5 h-4">
              <span className={`w-2 h-2 rounded-full ${friend.isOnline ? 'bg-emerald-500' : 'bg-slate-600'}`} />
              {friendTyping ? (
                <span className="flex items-center gap-1" aria-label="typing">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0.2s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0.4s]" />
                </span>
              ) : (
                <span>{friend.isOnline ? 'Online' : 'Offline'}</span>
              )}
            </div>
          </div>
          </button>
        </div>
        <div className="flex items-center gap-2 relative">
          <button
            onClick={() => {
              setLangOpen(o => !o);
              setCallOpen(false);
            }}
            className={`${iconBtn} ${lang ? 'ring-2 ring-cyan-400' : ''}`}
            title={lang ? 'Translating incoming messages' : 'Translate incoming messages'}
            aria-label="Translate incoming messages"
          >
            <Languages className="w-4 h-4" />
          </button>
          {langOpen && (
            <div className="absolute right-0 top-12 z-40 w-60 max-h-80 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 shadow-xl p-2">
              <p className="px-2 py-1 text-[11px] text-slate-400">Show incoming messages in:</p>
              <button onClick={() => chooseLang('')} className={`w-full text-left px-3 py-2 rounded-lg text-sm ${!lang ? 'bg-slate-800 text-white' : 'text-slate-200 hover:bg-slate-800'}`}>Off (original language)</button>
              {LANGUAGES.map(([code, name]) => (
                <button key={code} onClick={() => chooseLang(code)} className={`w-full text-left px-3 py-2 rounded-lg text-sm ${lang === code ? 'bg-slate-800 text-white' : 'text-slate-200 hover:bg-slate-800'}`}>{name}</button>
              ))}
            </div>
          )}
          {!friend.isAdmin && (
            <>
              <button
                onClick={() => {
                  setCallOpen(o => !o);
                  setLangOpen(false);
                }}
                disabled={callDisabled}
                className={iconBtn}
                title={callHint || 'Call'}
                aria-label="Call"
                aria-expanded={callOpen}
              >
                <Phone className="w-4 h-4" />
              </button>
              {callOpen && (
                <div className="absolute right-0 top-12 z-40 w-48 rounded-2xl border border-slate-700 bg-slate-900 shadow-xl p-2">
                  <button
                    onClick={() => {
                      setCallOpen(false);
                      onCall('audio');
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-100 hover:bg-slate-800"
                  >
                    <Phone className="w-4 h-4" /> Audio call
                  </button>
                  <button
                    onClick={() => {
                      setCallOpen(false);
                      onCall('video');
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-slate-100 hover:bg-slate-800"
                  >
                    <Video className="w-4 h-4" /> Video call
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {transNote && <p role="status" className="shrink-0 px-4 py-1.5 text-[11px] text-amber-300 bg-slate-900/80 border-b border-slate-800">{transNote}</p>}
      {(pinned.length > 0 || pinNote) && (
        <div className="shrink-0 border-b border-slate-800 bg-slate-900/80 px-4 py-2 space-y-1">
          {pinned.map(m => (
            <button
              key={m.id}
              onClick={() => document.getElementById(`msg-${m.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className="w-full flex items-center gap-2 text-left text-xs text-slate-200"
            >
              <Pin className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span className="truncate">{m.file ? `File: ${m.file.name}` : m.message}</span>
            </button>
          ))}
          {pinNote && <p role="status" className="text-[11px] text-amber-300">{pinNote}</p>}
        </div>
      )}

      <div
        className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-3 chat-wallpaper"
        style={{ backgroundImage: wallpaperBackground(wallpaperUrl, wallOpacity) }}
        onClick={() => setPickerFor(null)}
        onScroll={() => setPickerFor(null)}
      >
        {convo.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-center">
            <MessageSquare className="w-12 h-12 mb-3 opacity-30" />
            <p className="text-sm font-medium">No messages with {friend.name} yet.</p>
            <p className="text-xs text-slate-600 mt-1">Say hello, or start a call with the icons above.</p>
          </div>
        ) : (
          convo.map(msg => {
            const mine = msg.senderId === me;
            const reactions = Object.values(msg.reactions ?? {});
            const myReaction = msg.reactions?.[me];
            return (
              <div key={msg.id} id={`msg-${msg.id}`} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div className="relative max-w-[92%] sm:max-w-xl">
                  <div
                    onPointerDown={e => startPress(e, msg)}
                    onPointerMove={movePress}
                    onPointerUp={cancelPress}
                    onPointerLeave={cancelPress}
                    onPointerCancel={cancelPress}
                    onContextMenu={e => e.preventDefault()}
                    onClick={e => {
                      e.stopPropagation();
                      if (pressFired.current) {
                        pressFired.current = false;
                        return;
                      }
                      if (!msg.deleted) {
                        // The reaction bar floats above everything, just over the message.
                        const r = e.currentTarget.getBoundingClientRect();
                        setPickerTop(Math.max(72, Math.min(r.top - 48, window.innerHeight - 120)));
                        setPickerFor(pickerFor === msg.id ? null : msg.id);
                      }
                    }}
                    style={mine ? { WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' } : { ...fsStyle, WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }}
                    className={`msg-text py-1 cursor-pointer select-none [-webkit-touch-callout:none] break-words text-left ${mine ? 'msg-mine' : 'msg-theirs'}`}
                  >
                    {msg.broadcast && <div className="text-[10px] font-semibold uppercase tracking-wider opacity-70 mb-1">📢 System Broadcast</div>}
                    {msg.forwarded && !msg.deleted && <div className="text-[11px] italic opacity-60 mb-0.5">↪ Forwarded</div>}
                    {msg.replyTo && !msg.deleted && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          document.getElementById(`msg-${msg.replyTo!.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                        className="block w-full text-left mb-1 rounded-lg border-l-4 border-slate-500 bg-slate-900/60 px-2 py-1 text-[13px] leading-snug"
                      >
                        <span className="block text-[11px] font-semibold opacity-70">{msg.replyTo.senderId === me ? 'You' : friend.name}</span>
                        <span className="block truncate opacity-80">{msg.replyTo.text}</span>
                      </button>
                    )}
                    {msg.deleted && <div className="italic opacity-60 text-base">🚫 This message was deleted</div>}
                    {msg.file?.permanent && msg.message && <div className="mb-2 break-words">{formatMessage(msg.message)}</div>}
                    {!msg.deleted && msg.file && !msg.file.gone && !msg.file.permanent && isPhotoFile(msg.file) && (
                      <PhotoPreview id={msg.file.id} onOpen={url => setViewing({ id: msg.file!.id, url })} />
                    )}
                    {!msg.deleted && msg.file && !msg.file.gone && !msg.file.permanent && isVideoFile(msg.file) && (
                      <VideoPreview id={msg.file.id} onOpen={url => setViewing({ id: msg.file!.id, url, video: true })} />
                    )}
                    {msg.deleted ? null : msg.file ? (
                      <div className="flex items-center gap-3 min-w-[12rem] text-sm rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2 text-slate-200">
                        <FileText className="w-8 h-8 shrink-0 opacity-80" />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium truncate">{msg.file.name}</div>
                          <div className="text-[11px] opacity-70">{formatBytes(msg.file.size)}</div>
                        </div>
                        {msg.file.gone ? (
                          <span className="text-[11px] opacity-70 shrink-0">No longer available</span>
                        ) : mine && !msg.file.permanent ? (
                          <span className="text-[11px] opacity-70 shrink-0">{msg.file.opened ? 'Opened' : 'Waiting…'}</span>
                        ) : (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              void download(msg.file!.id);
                            }}
                            disabled={downloading === msg.file.id}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-accent-ink text-xs font-semibold flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {downloading === msg.file.id ? 'Saving…' : 'Save'}
                          </button>
                        )}
                      </div>
                    ) : LOC_RE.test(msg.message) ? (
                      (() => {
                        const [, lat, lng] = msg.message.match(LOC_RE)!;
                        return (
                          <a
                            href={`https://www.google.com/maps?q=${lat},${lng}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={e => e.stopPropagation()}
                            className="flex items-center gap-3 min-w-[12rem] rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2 text-slate-200"
                          >
                            <span className="w-10 h-10 shrink-0 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center"><MapPin className="w-5 h-5" /></span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold">{mine ? 'You shared your location' : 'Shared location'}</span>
                              <span className="block text-[11px] text-cyan-400 underline">Open in Maps</span>
                            </span>
                          </a>
                        );
                      })()
                    ) : CONTACT_RE.test(msg.message) ? (
                      (() => {
                        const [, cName, cId] = msg.message.match(CONTACT_RE)!;
                        const self = cId === me;
                        return (
                          <div className="min-w-[12rem] rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2 text-slate-200">
                            <div className="flex items-center gap-3">
                              <span className="w-10 h-10 shrink-0 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-base font-bold">{cName.charAt(0).toUpperCase()}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold truncate">{cName}</span>
                                <span className="block text-[11px] font-mono text-cyan-400">{cId}</span>
                              </span>
                            </div>
                            {!self && (
                              <button
                                onClick={async e => {
                                  e.stopPropagation();
                                  if (isFriend(cId)) return onOpenContact?.(cId);
                                  const r = await onAddContact?.(cId);
                                  setCardNote(r ?? 'Friend request sent');
                                  setTimeout(() => setCardNote(''), 2500);
                                }}
                                className="mt-2 w-full h-8 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-accent-ink text-xs font-semibold"
                              >
                                {isFriend(cId) ? 'Message' : 'Add friend'}
                              </button>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      formatMessage(!mine && lang && translated[msg.id] && !showOriginal[msg.id] ? translated[msg.id] : msg.message)
                    )}
                    {!mine && lang && !msg.file && !msg.deleted && msg.message && !isCard(msg.message) && (
                      translated[msg.id] ? (
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            setShowOriginal(p => ({ ...p, [msg.id]: !p[msg.id] }));
                          }}
                          className="mt-0.5 block text-[11px] text-slate-400 underline underline-offset-2"
                        >
                          {showOriginal[msg.id] ? 'Show translation' : 'Translated · show original'}
                        </button>
                      ) : translated[msg.id] === undefined ? (
                        <span className="mt-0.5 block text-[11px] text-slate-500">Translating…</span>
                      ) : null
                    )}
                    {reactions.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5 -mb-0.5">
                        {reactions.map((emoji, i) => (
                          <span key={i} className="bg-slate-900/80 border border-slate-700 px-1.5 py-0.5 rounded-full text-[11px]">{emoji}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  {pickerFor === msg.id && createPortal(
                    <div
                      style={{ top: pickerTop }}
                      className={`fixed ${mine ? 'right-3' : 'left-3'} flex items-center gap-1 bg-slate-900 border border-slate-700 px-3 py-1.5 rounded-full shadow-xl z-[100] text-lg`}
                      onClick={e => e.stopPropagation()}
                    >
                      <button
                        onClick={async () => {
                          setPickerFor(null);
                          setPinNote((await onPin(msg.id, !msg.pinned)) ?? '');
                        }}
                        className={`p-1 rounded ${msg.pinned ? 'bg-slate-700 text-cyan-400' : 'text-slate-300'}`}
                        title={msg.pinned ? 'Unpin message' : 'Pin message'}
                        aria-label={msg.pinned ? 'Unpin message' : 'Pin message'}
                      >
                        <Pin className="w-4 h-4" />
                      </button>
                      {EMOJIS.map(emoji => (
                        <button
                          key={emoji}
                          onClick={() => {
                            onReact(msg.id, myReaction === emoji ? '' : emoji);
                            setPickerFor(null);
                          }}
                          className={`hover:scale-125 transition-transform p-0.5 rounded ${myReaction === emoji ? 'bg-slate-700' : ''}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>,
                    document.body
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-[10px] text-slate-500">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {msg.edited && !msg.deleted && <span className="text-[10px] text-slate-500 italic">edited</span>}
                  {mine && (
                    <div className="flex items-center gap-0.5" title={`Status: ${msg.status}`}>
                      <span className={dot(true)} />
                      <span className={dot(msg.status !== 'sent')} />
                      <span className={dot(msg.status === 'read')} />
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {(progress !== null || fileError) && (
        <div className="px-4 py-2 border-t border-slate-800 bg-slate-900/60 text-xs">
          {progress !== null ? (
            <div>
              <div className="text-slate-300 mb-1">{phaseLabel(progress.phase)}… {Math.round(progress.p * 100)}%</div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-cyan-500 transition-all" style={{ width: `${progress.p * 100}%` }} />
              </div>
            </div>
          ) : (
            <span role="alert" className="text-rose-400">{fileError}</span>
          )}
        </div>
      )}

      {!readOnly && (replyingTo || editing) && (
        <div className="px-3 sm:px-4 pt-2 border-t border-slate-800 bg-slate-900/40 flex items-center gap-2">
          <div className="min-w-0 flex-1 rounded-lg border-l-4 border-cyan-500 bg-slate-900 px-2 py-1 text-xs">
            <span className="block font-semibold text-cyan-400">{editing ? 'Editing message' : `Replying to ${replyingTo!.senderId === me ? 'yourself' : friend.name}`}</span>
            <span className="block truncate text-slate-300">{(editing ?? replyingTo)!.file ? `File: ${(editing ?? replyingTo)!.file!.name}` : (editing ?? replyingTo)!.message}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (editing) setInput('');
              setEditing(null);
              setReplyingTo(null);
            }}
            className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-300"
            aria-label="Cancel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {menuFor && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setMenuFor(null)}>
          <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-3 pb-6" onClick={e => e.stopPropagation()}>
            <div className="mx-2 mb-2 px-3 py-2 rounded-xl bg-slate-950 text-xs text-slate-300 truncate">{menuFor.deleted ? 'Deleted message' : menuFor.file ? `File: ${menuFor.file.name}` : menuFor.message}</div>
            {!deleting ? (
              <div className="flex flex-col">
                {(() => {
                  const m = menuFor;
                  const textOk = !m.deleted && !m.file && !!m.message;
                  const item = 'w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm text-slate-100 hover:bg-slate-800 text-left';
                  return (
                    <>
                      {textOk && (
                        <button className={item} onClick={() => { void copyText(m.message); setMenuFor(null); }}>
                          <Copy className="w-4 h-4" /> Copy
                        </button>
                      )}
                      {!m.deleted && !readOnly && (
                        <button className={item} onClick={() => { setEditing(null); setReplyingTo(m); setMenuFor(null); taRef.current?.focus(); }}>
                          <CornerUpLeft className="w-4 h-4" /> Reply
                        </button>
                      )}
                      {textOk && (
                        <button className={item} onClick={() => { setForwarding(m); setMenuFor(null); }}>
                          <Forward className="w-4 h-4" /> Forward
                        </button>
                      )}
                      {textOk && m.senderId === me && !m.broadcast && (
                        <button className={item} onClick={() => { setReplyingTo(null); setEditing(m); setInput(m.message); setMenuFor(null); setTimeout(() => taRef.current?.focus(), 50); }}>
                          <Pencil className="w-4 h-4" /> Edit
                        </button>
                      )}
                      <button className={`${item} text-rose-400`} onClick={() => setDeleting(true)}>
                        <Trash2 className="w-4 h-4" /> Delete
                      </button>
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="flex flex-col">
                <p className="px-4 py-2 text-xs text-slate-400">Delete this message?</p>
                <button className="w-full px-4 py-3 rounded-xl text-sm text-rose-400 hover:bg-slate-800 text-left" onClick={() => { onDelete(menuFor.id, 'me'); setMenuFor(null); }}>
                  Delete for you
                  <span className="block text-[11px] text-slate-500">Removed only from your phone.</span>
                </button>
                {menuFor.senderId === me && !menuFor.broadcast && !menuFor.file && !menuFor.deleted && (
                  <button className="w-full px-4 py-3 rounded-xl text-sm text-rose-400 hover:bg-slate-800 text-left" onClick={() => { onDelete(menuFor.id, 'all'); setMenuFor(null); }}>
                    Delete for everyone
                    <span className="block text-[11px] text-slate-500">{friend.name} will see “This message was deleted”.</span>
                  </button>
                )}
                <button className="w-full px-4 py-3 rounded-xl text-sm text-slate-300 hover:bg-slate-800 text-left" onClick={() => setMenuFor(null)}>Cancel</button>
              </div>
            )}
          </div>
        </div>
      )}
      {forwarding && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setForwarding(null)}>
          <div className="w-full max-w-sm max-h-[80dvh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-4 pb-6" onClick={e => e.stopPropagation()}>
            <h4 className="text-sm font-bold text-white">Forward to…</h4>
            <p className="mt-1 mb-3 text-xs text-slate-400 truncate">{forwarding.message}</p>
            {forwardTargets.length === 0 ? (
              <p className="text-xs text-slate-500">You have no friends to forward to yet.</p>
            ) : (
              forwardTargets.map(f => (
                <button
                  key={f.userId}
                  onClick={() => {
                    onForward(f.userId, forwarding.message);
                    setForwarding(null);
                    setMenuNote(`Forwarded to ${f.name}`);
                    setTimeout(() => setMenuNote(''), 2000);
                  }}
                  className="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-slate-800 text-left"
                >
                  <Avatar avatar={f.avatar} photoUrl={f.photoUrl} />
                  <span className="text-sm text-white truncate">{f.name}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
      {plusOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => !plusBusy && setPlusOpen(false)}>
          <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-4 pb-6 space-y-1" onClick={e => e.stopPropagation()}>
            <h4 className="px-2 pb-2 text-sm font-bold text-white">Share with {friend.name}</h4>
            <button disabled={plusBusy} onClick={sendLocation} className="w-full flex items-center gap-3 px-2 py-3 rounded-xl hover:bg-slate-800 disabled:opacity-60 text-left">
              <span className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center"><MapPin className="w-5 h-5" /></span>
              <span>
                <span className="block text-sm text-white">{plusBusy ? 'Finding your location…' : 'My location'}</span>
                <span className="block text-[11px] text-slate-400">Sends where you are now as a map pin</span>
              </span>
            </button>
            <button
              disabled={plusBusy}
              onClick={() => {
                setPlusOpen(false);
                setContactErr('');
                setContactOpen(true);
              }}
              className="w-full flex items-center gap-3 px-2 py-3 rounded-xl hover:bg-slate-800 disabled:opacity-60 text-left"
            >
              <span className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-400 flex items-center justify-center"><UserRound className="w-5 h-5" /></span>
              <span>
                <span className="block text-sm text-white">Contact</span>
                <span className="block text-[11px] text-slate-400">Send someone's Kite ID as a card</span>
              </span>
            </button>
          </div>
        </div>
      )}
      {contactOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => !plusBusy && setContactOpen(false)}>
          <form onSubmit={sendContact} className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl p-4 pb-6 space-y-3" onClick={e => e.stopPropagation()}>
            <h4 className="text-sm font-bold text-white">Send a contact</h4>
            {forwardTargets.filter(f => f.userId !== friend.userId).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {forwardTargets
                  .filter(f => f.userId !== friend.userId)
                  .slice(0, 12)
                  .map(f => (
                    <button type="button" key={f.userId} onClick={() => setContactId(f.userId)} className={`px-2.5 py-1 rounded-full text-[11px] ${contactId === f.userId ? 'bg-cyan-500 text-accent-ink' : 'bg-slate-800 text-slate-300'}`}>
                      {f.name}
                    </button>
                  ))}
              </div>
            )}
            <input
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-white font-mono uppercase focus:outline-none focus:border-cyan-500"
              required
              maxLength={20}
              placeholder="Any User ID, e.g. ALEX123"
              value={contactId}
              onChange={e => setContactId(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
              autoCapitalize="characters"
            />
            {contactErr && <p role="alert" className="text-xs text-rose-400">{contactErr}</p>}
            <button type="submit" disabled={plusBusy || contactId.length < 3} className="w-full h-11 rounded-xl bg-cyan-500 disabled:opacity-60 text-accent-ink text-sm font-semibold">
              {plusBusy ? 'Checking…' : 'Send contact'}
            </button>
          </form>
        </div>
      )}
      {viewing && (
        <div className="fixed inset-0 z-[70] bg-black/95 flex flex-col" onClick={() => setViewing(null)}>
          <div className="flex items-center justify-end gap-2 p-3 shrink-0" onClick={e => e.stopPropagation()}>
            {messages.some(m => m.file?.id === viewing.id && m.senderId !== me) && (
              <button
                onClick={() => void download(viewing.id)}
                disabled={downloading === viewing.id}
                className="h-10 px-4 rounded-xl bg-cyan-500 disabled:opacity-60 text-accent-ink text-sm font-semibold flex items-center gap-1"
              >
                <Download className="w-4 h-4" />
                {downloading === viewing.id ? 'Saving…' : 'Save'}
              </button>
            )}
            <button onClick={() => setViewing(null)} className="w-10 h-10 rounded-xl bg-slate-800 text-white flex items-center justify-center" aria-label="Close">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-2">
            {viewing.video ? (
              <video src={viewing.url} controls autoPlay playsInline className="max-w-full max-h-full" onClick={e => e.stopPropagation()} />
            ) : (
              <img src={viewing.url} alt="" className="max-w-full max-h-full object-contain" onClick={e => e.stopPropagation()} />
            )}
          </div>
          {fileError && <p role="alert" className="pb-4 text-center text-xs text-amber-300">{fileError}</p>}
        </div>
      )}
      {cardNote && <div role="status" className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-slate-800 border border-slate-700 text-xs text-white">{cardNote}</div>}
      {menuNote && <div role="status" className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-slate-800 border border-slate-700 text-xs text-white">{menuNote}</div>}
      {readOnly && (
        <div className="p-4 border-t border-slate-800 bg-slate-900/40 text-center text-xs text-slate-400">Only System Admin can send messages here.</div>
      )}
      {!readOnly && hasSel && (
        <div className="px-3 sm:px-4 pt-2 border-t border-slate-800 bg-slate-900/40 flex items-center gap-2" role="toolbar" aria-label="Text formatting">
          <span className="text-[11px] text-slate-400 mr-1">Format:</span>
          <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => format('*')} className={fmtBtn} aria-label="Bold" title="Bold"><Bold className="w-4 h-4" /></button>
          <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => format('_')} className={fmtBtn} aria-label="Italic" title="Italic"><Italic className="w-4 h-4" /></button>
          <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => format('~')} className={fmtBtn} aria-label="Strikethrough" title="Strikethrough"><Strikethrough className="w-4 h-4" /></button>
          <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => format('```')} className={`${fmtBtn} font-mono text-xs`} aria-label="Monospace" title="Monospace">{'</>'}</button>
          <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => format('`')} className={fmtBtn} aria-label="Inline code" title="Inline code"><Code className="w-4 h-4" /></button>
        </div>
      )}
      {!readOnly && <form onSubmit={submit} className="p-3 sm:p-4 border-t border-slate-800 bg-slate-900/40 flex gap-3 items-end">
        {filesEnabled && (
          <>
            <input ref={fileInput} type="file" className="hidden" onChange={pickFile} />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={progress !== null}
              className="w-11 h-11 shrink-0 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 flex items-center justify-center border border-slate-700"
              title="Send a file (kept only until it is downloaded)"
              aria-label="Attach a file"
            >
              <Paperclip className="w-4 h-4" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setPlusOpen(true)}
          className="w-11 h-11 shrink-0 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center border border-slate-700"
          title="Share location or a contact"
          aria-label="Share location or a contact"
        >
          <Plus className="w-5 h-5" />
        </button>
        <textarea
          ref={taRef}
          rows={1}
          value={input}
          onChange={handleChange}
          onSelect={e => setHasSel(e.currentTarget.selectionStart !== e.currentTarget.selectionEnd)}
          onBlur={() => setTimeout(() => setHasSel(false), 150)}
          onKeyDown={e => {
            // On a computer Enter sends and Shift+Enter makes a new line. On a phone Enter makes a new line; use the send button.
            if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          maxLength={2000}
          placeholder={`Message ${friend.name}…`}
          className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-base text-white focus:outline-none focus:border-cyan-500 resize-none leading-snug"
        />
        <button type="submit" className="w-11 h-11 bg-cyan-500 hover:bg-cyan-400 text-accent-ink rounded-xl flex items-center justify-center shrink-0" aria-label="Send">
          <KiteIcon className="w-6 h-6" />
        </button>
      </form>}
    </div>
  );
}
