// KiteChat on Cloudflare, phase 2: accounts, friends, chat, System Broadcast and pins.
// One Durable Object ("the hub") holds everything and talks to phones over hibernating WebSockets.
// Calls, files, profiles and Kite Network come in later phases.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { DurableObject } from 'cloudflare:workers';
import { data, messageIndex, initStore, save, addMessage as storeAdd, messagesFor as storeMessagesFor, type User, type Message } from './store.ts';
import { ENV, BUCKET, setEnv } from './runtime.ts';
import { initR2, r2Enabled, signGet, signPut, head } from './r2.ts';
import { initModeration, blockedMessage, moderationEnabled } from './moderation.ts';
import { makeVapid, sendWebPush, type Vapid } from './push.ts';
import { mediaRouter } from './media.ts';
import { networkRouter } from './network.ts';
import { friendsRouter } from './friends.ts';

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const err = (message: string, status: number, extra: object = {}) => json({ error: message, ...extra }, status);
/**
 * A second, longer-lasting copy of the phone's device id, kept as a cookie. Some phones (especially iPhone Safari)
 * wipe the app's own storage, which made the same phone look like a new device.
 */
const DEV_COOKIE = 'kite_dev';
const devCookieOf = (req: Request) => (req.headers.get('cookie') || '').match(/(?:^|;\s*)kite_dev=([A-Za-z0-9-]{8,64})/)?.[1] ?? '';
const withDevCookie = (res: Response, deviceId: string) => {
  if (deviceId.length >= 8 && /^[A-Za-z0-9-]+$/.test(deviceId)) {
    res.headers.append('set-cookie', `${DEV_COOKIE}=${deviceId}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax`);
  }
  return res;
};
const uuid = () => crypto.randomUUID();
const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('');
/** Easy-to-read temporary password (no 0/O or 1/l/I). */
const tempPassword = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), x => A[x % A.length]).join('');
};
const deviceLabel = (ua: string) => {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iOS/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Unknown device';
  const model = ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\sBuild|[;)])/i)?.[1]?.trim();
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Browser' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${model && !/^K$/.test(model) ? model + ' (' + os + ')' : os}, ${br}`;
};
const placeOf = (req: Request) => {
  const c = (req as any).cf ?? {};
  const bits = [c.city, c.country].filter(Boolean);
  return bits.length ? bits.join(', ') : 'unknown place';
};
const geoOf = (req: Request) => {
  const c = (req as any).cf ?? {};
  return { state: typeof c.region === 'string' ? c.region : '', city: typeof c.city === 'string' ? c.city : '' };
};
const PENDING_MS = 10 * 60 * 1000;
/** How long a login code from the admin works, and how many wrong tries it allows. */
const CODE_MS = 24 * 3600 * 1000;
const CODE_TRIES = 5;
/** 6 letters and numbers, easy to read (no 0/O or 1/I). */
const loginCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), x => A[x % A.length]).join('');
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Mobile number: 10 to 15 digits, an optional + in front. Spaces and dashes are removed first. */
const cleanMobile = (v: unknown) => (typeof v === 'string' ? v.replace(/[\s-]/g, '').slice(0, 16) : '');
const MOBILE_RE = /^\+?\d{10,15}$/;

const BLOCKED_MSG = blockedMessage;
const TOKEN_TTL = 30 * 24 * 3600 * 1000;

async function pbkdf2(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `p1:${b64(salt)}:${await pbkdf2(password, salt)}`;
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [tag, salt, hash] = stored.split(':');
  if (tag !== 'p1' || !salt || !hash) return false; // old Render-style hashes are handled at the final move
  const got = await pbkdf2(password, unb64(salt));
  if (got.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
}
async function signToken(secret: string, uid: string) {
  const payload = b64(enc.encode(JSON.stringify({ uid, exp: Date.now() + TOKEN_TTL })));
  return `${payload}.${await hmac(secret, payload)}`;
}
async function verifyToken(secret: string, token: unknown): Promise<string | null> {
  if (typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || (await hmac(secret, payload)) !== sig) return null;
  try {
    const { uid, exp } = JSON.parse(new TextDecoder().decode(unb64(payload)));
    return typeof uid === 'string' && typeof exp === 'number' && exp > Date.now() ? uid : null;
  } catch {
    return null;
  }
}

/** Languages people can translate into (code -> name). */
const LANGS: Record<string, string> = {
  en: 'English', hi: 'Hindi', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', ur: 'Urdu',
  es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', ru: 'Russian', ar: 'Arabic', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', th: 'Thai', vi: 'Vietnamese'
};

/** Who the notification server is told sent the pushes. */
const PUSH_SUBJECT = 'https://kitechat-test.nexussupport-h2.workers.dev';

export class Hub extends DurableObject {
  vapid: Vapid | null = null;
  buckets = new Map<string, { count: number; reset: number }>();
  routers: any[] = [];
  sweepers: (() => Promise<void>)[] = [];

  get users() {
    return data.users;
  }
  get messages() {
    return data.messages;
  }
  get index() {
    return messageIndex;
  }

  constructor(ctx: any, env: any) {
    super(ctx, env);
    setEnv(env);
    initR2();
    initModeration();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      await initStore(ctx.storage);
      // Notification keys: made once, then kept.
      this.vapid = ((await ctx.storage.get('x:vapid')) as Vapid | undefined) ?? null;
      if (!this.vapid) {
        this.vapid = await makeVapid();
        await ctx.storage.put('x:vapid', this.vapid);
      }
      this.syncAdminFriends();
      this.syncBroadcasts();
      // Pictures, files, profiles and Kite Network (the same code that runs on Render).
      const io = {
        to: (room: string) => {
          const rooms = [room];
          const o: any = {
            to: (r: string) => (rooms.push(r), o),
            emit: (event: string, payload: unknown) => this.emitTo(rooms.map(r => r.replace(/^user:/, '')), event, payload)
          };
          return o;
        }
      };
      const requireAuth = async (req: any, res: any, next: any) => {
        const h: string = req.headers.authorization || '';
        const uid = await verifyToken(this.secret, h.startsWith('Bearer ') ? h.slice(7) : '');
        const user = uid ? this.users[uid] : undefined;
        if (!user) return res.status(401).json({ error: 'Unauthorized' });
        if (user.blocked) return res.status(403).json({ error: BLOCKED_MSG, blocked: true });
        res.locals.user = user;
        next();
      };
      const areFriends = (a: string, b: string) => this.areFriends(a, b);
      const net = networkRouter({ io, requireAuth, areFriends, isAdmin: (u: User) => u.userId === this.adminId });
      const media = mediaRouter({
        io,
        requireAuth,
        areFriends,
        isOnline: (id: string) => this.isOnline(id),
        notifyOffline: (recipientId: string, senderId: string) => {
          if (!this.isOnline(recipientId)) this.pushTo(recipientId, { kind: 'message', title: this.users[senderId]?.name ?? 'KiteChat', body: 'Sent you a file', tag: 'msg-' + senderId, silent: !!this.prefOf(recipientId, senderId).silent });
        }
      });
      const friends = friendsRouter({ io, requireAuth, friendView: (u: User) => this.friendView(u), photoUrl: (u: User) => this.photoUrlOf(u) });
      this.routers = [net, friends, media];
      if (media.sweep) this.sweepers.push(media.sweep);
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 10 * 60_000);
    });
  }

  /** Sends a closed-app notification to every phone this person has allowed notifications on. */
  pushTo(userId: string, message: { kind: 'message' | 'call'; title: string; body: string; tag: string; silent?: boolean }, urgent = false) {
    const u = this.users[userId];
    const v = this.vapid;
    if (!u?.pushSubs?.length || !v) return;
    this.ctx.waitUntil(
      (async () => {
        const dead = new Set<string>();
        await Promise.all(
          (u.pushSubs ?? []).map(async s => {
            const r = await sendWebPush(s, message, v, PUSH_SUBJECT, { ttl: urgent ? 45 : 86400, urgent });
            if (r === 'gone') dead.add(s.endpoint);
          })
        );
        if (dead.size) {
          u.pushSubs = (u.pushSubs ?? []).filter(s => !dead.has(s.endpoint));
          this.saveUser(u);
        }
      })()
    );
  }

  /** Every 10 minutes: remove expired stories and shared files. */
  async alarm() {
    for (const f of this.sweepers) await f().catch(e => console.error('sweep failed', e));
    await this.ctx.storage.setAlarm(Date.now() + 10 * 60_000);
  }

  // ---------- small helpers ----------

  get adminId(): string {
    return (ENV.ADMIN_ID || 'KITE_ADMIN').trim().toUpperCase();
  }
  get secret(): string {
    return (this.env as any).AUTH_SECRET;
  }
  saveUser(_u: User) {
    save();
  }
  addMessage(m: Message) {
    storeAdd(m);
  }
  saveMsg(_m: Message) {
    save();
  }
  /** One person's settings for their chat with a friend. */
  prefOf(userId: string, friendId: string) {
    return this.users[userId]?.chatPrefs?.[friendId] ?? {};
  }
  messagesFor(userId: string, limit = 1000): Message[] {
    return storeMessagesFor(userId, limit);
  }
  publicUser(u: User) {
    return { userId: u.userId, name: u.name, avatar: u.avatar, isAdmin: u.userId === this.adminId, mustChangePassword: !!u.mustChangePassword };
  }
  /** What a person sees about themselves (never sent to friends). */
  selfUser(u: User) {
    return { ...this.publicUser(u), needsContact: u.userId !== this.adminId && (!u.regEmail || !u.mobile) };
  }
  /** Remembers the name of a phone when it becomes a registered phone. */
  nameDevice(u: User, deviceId: string, label: string) {
    if (deviceId.length < 8) return;
    const names = { ...(u.deviceNames ?? {}) };
    if (!names[deviceId]) names[deviceId] = { label, at: Date.now() };
    const keep = new Set(u.trustedDevices ?? []);
    for (const k of Object.keys(names)) if (!keep.has(k)) delete names[k];
    u.deviceNames = names;
  }
  socketsOf(userId: string): WebSocket[] {
    return this.ctx.getWebSockets('u:' + userId);
  }
  isOnline(userId: string, except?: WebSocket) {
    return this.socketsOf(userId).some(w => w !== except && w.readyState === WebSocket.OPEN);
  }
  async photoUrlOf(u: User): Promise<string | null> {
    return r2Enabled && u.photo ? await signGet(u.photo.key, { expiresIn: 3600 }).catch(() => null) : null;
  }
  friendView(u: User) {
    return { ...this.publicUser(u), isOnline: this.isOnline(u.userId), ...(u.style?.share ? { style: { color: u.style.color, font: u.style.font, accent: u.style.accent } } : {}) };
  }
  areFriends(a: string, b: string) {
    return !!this.users[a]?.friends.includes(b);
  }
  /** Send an event to every open connection of these people. */
  emitTo(ids: string[], event: string, data: unknown) {
    const frame = JSON.stringify({ e: event, d: data });
    for (const id of new Set(ids)) {
      for (const w of this.socketsOf(id)) {
        try {
          w.send(frame);
        } catch {
          /* closed */
        }
      }
    }
  }
  // ---------- calls ----------

  calls = new Map<string, { callerId: string; calleeId: string; type?: 'audio' | 'video' }>();
  iceCache: { at: number; servers: any[] } | null = null;

  /** Free STUN, plus Cloudflare's relay (TURN) when its keys are set, so calls also work on mobile data. */
  async iceServers(): Promise<any[]> {
    const stun = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
    if (!ENV.TURN_KEY_ID || !ENV.TURN_API_TOKEN) return [stun];
    if (this.iceCache && Date.now() - this.iceCache.at < 30 * 60 * 1000) return this.iceCache.servers;
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${ENV.TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ENV.TURN_API_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 })
      });
      if (!r.ok) return [stun];
      const j: any = await r.json();
      const relay = Array.isArray(j.iceServers) ? j.iceServers : [];
      const servers = [stun, ...relay];
      this.iceCache = { at: Date.now(), servers };
      return servers;
    } catch {
      return [stun];
    }
  }

  attOf(ws: WebSocket): { uid: string; cid: string; roomId?: string; call?: { callerId: string; calleeId: string; type?: 'audio' | 'video' } } {
    return (ws.deserializeAttachment() as any) ?? {};
  }
  roomMembers(roomId: string): WebSocket[] {
    return this.ctx.getWebSockets().filter(w => w.readyState === WebSocket.OPEN && this.attOf(w).roomId === roomId);
  }
  /** The call's two people. Rebuilt from the open connections if the hub was asleep in between. */
  callOf(roomId: string) {
    let c = this.calls.get(roomId);
    if (!c) {
      for (const w of this.ctx.getWebSockets()) {
        const a = this.attOf(w);
        if (a.roomId === roomId && a.call) {
          c = a.call;
          this.calls.set(roomId, c);
          break;
        }
      }
    }
    return c;
  }
  userInRoom(userId: string): boolean {
    return this.socketsOf(userId).some(w => w.readyState === WebSocket.OPEN && !!this.attOf(w).roomId);
  }
  leaveRoom(ws: WebSocket, except?: boolean) {
    const a = this.attOf(ws);
    if (!a.roomId) return;
    const roomId = a.roomId;
    const { roomId: _r, call: _c, ...rest } = a;
    try {
      ws.serializeAttachment(rest);
    } catch {
      /* closed */
    }
    const frame = JSON.stringify({ e: 'peer-left', d: { socketId: a.cid } });
    const others = this.roomMembers(roomId).filter(w => w !== ws);
    for (const w of others) {
      try {
        w.send(frame);
      } catch {
        /* closed */
      }
    }
    if (others.length === 0 && !except) this.calls.delete(roomId);
  }

  rateLimit(req: Request, path: string, max: number, windowMs: number): boolean {
    const key = `${path}:${req.headers.get('cf-connecting-ip') || ''}`;
    const now = Date.now();
    const b = this.buckets.get(key);
    if (!b || b.reset < now) {
      this.buckets.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    return ++b.count <= max;
  }

  syncAdminFriends() {
    const admin = this.users[this.adminId];
    if (!admin) return;
    for (const u of Object.values(this.users)) {
      if (u.userId === admin.userId) continue;
      if (!u.friends.includes(admin.userId)) {
        u.friends.push(admin.userId);
        this.saveUser(u);
      }
      if (!admin.friends.includes(u.userId)) {
        admin.friends.push(u.userId);
        this.saveUser(admin);
      }
    }
  }
  /** New people get every earlier admin broadcast too, in the original order. */
  syncBroadcasts() {
    const admin = this.users[this.adminId];
    if (!admin) return;
    const sent = this.messages.filter(m => m.senderId === admin.userId && m.broadcast);
    const seen = new Map<string, Message>();
    for (const m of sent) {
      const key = m.broadcastId ?? m.message;
      if (!seen.has(key) || m.timestamp < seen.get(key)!.timestamp) seen.set(key, m);
    }
    const all = [...seen.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp);
    for (const u of Object.values(this.users)) {
      if (u.userId === admin.userId) continue;
      const have = new Set(sent.filter(m => m.recipientId === u.userId).map(m => m.broadcastId ?? m.message));
      for (const [key, original] of all) {
        if (have.has(key)) continue;
        const newId = uuid();
        this.addMessage({
          id: newId,
          senderId: admin.userId,
          recipientId: u.userId,
          message: original.message,
          timestamp: original.timestamp,
          status: 'sent',
          reactions: {},
          broadcast: true,
          broadcastId: original.broadcastId,
          ...(original.bcKey && original.file
            ? { bcKey: original.bcKey, bcMime: original.bcMime, file: { ...original.file, id: `bc:${newId}` } }
            : {})
        });
      }
    }
  }

  async auth(req: Request): Promise<User | Response> {
    const h = req.headers.get('authorization') || '';
    const uid = await verifyToken(this.secret, h.startsWith('Bearer ') ? h.slice(7) : '');
    const user = uid ? this.users[uid] : undefined;
    if (!user) return err('Unauthorized', 401);
    if (user.blocked) return err(BLOCKED_MSG, 403, { blocked: true });
    return user;
  }

  // ---------- HTTP ----------

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    if (!this.secret) return err('AUTH_SECRET is not set on the server', 500);

    if (path === '/ws') return this.openSocket(req, url);

    const body: any = req.method === 'POST' || req.method === 'PATCH' ? await req.json().catch(() => ({})) : {};

    // --- a quick health check of file storage (shows only yes/no answers, never secrets) ---
    if (req.method === 'GET' && path === '/api/diag') {
      const out: Record<string, unknown> = {
        r2Enabled,
        hasBucket: !!BUCKET,
        hasAccountId: !!ENV.R2_ACCOUNT_ID,
        hasAccessKey: !!ENV.R2_ACCESS_KEY_ID,
        hasSecretKey: !!ENV.R2_SECRET_ACCESS_KEY,
        bucketName: ENV.R2_BUCKET || null,
        moderationOn: moderationEnabled,
        relayOn: !!(ENV.TURN_KEY_ID && ENV.TURN_API_TOKEN),
        adminIdSet: !!ENV.ADMIN_ID,
        adminIdLength: (ENV.ADMIN_ID || '').length,
        adminAccountExists: !!this.users[this.adminId],
        adminIdStartsWith: this.adminId.slice(0, 3),
        accountIdLength: (ENV.R2_ACCOUNT_ID || '').length,
        accessKeyLength: (ENV.R2_ACCESS_KEY_ID || '').length,
        secretKeyLength: (ENV.R2_SECRET_ACCESS_KEY || '').length
      };
      if (r2Enabled) {
        try {
          // 404 = the signature was accepted (the file just does not exist). 403 = wrong keys.
          const g = await fetch(await signGet('diag/none.txt', { expiresIn: 60 }), { method: 'GET' });
          out.signedReadStatus = g.status;
          if (g.status !== 404) out.signedReadReply = (await g.text()).slice(0, 300);
          // Upload a tiny file with a signed link, exactly like a phone would, then remove it.
          const put = await fetch(await signPut('diag/test.txt', 'text/plain', 2, 60), {
            method: 'PUT',
            headers: { 'content-type': 'text/plain' },
            body: 'ok'
          });
          out.signedUploadStatus = put.status;
          if (put.status >= 400) out.signedUploadReply = (await put.text()).slice(0, 300);
          await BUCKET.delete('diag/test.txt');
        } catch (e) {
          out.problem = String((e as any)?.message ?? e).slice(0, 200);
        }
      }
      return json(out);
    }

    // --- no login needed ---
    if (req.method === 'POST' && path === '/api/register') {
      if (!this.rateLimit(req, path, 10, 60_000)) return err('Too many attempts, try again in a minute', 429);
      const { userId, password, name } = body;
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 64) : '';
      if (typeof userId !== 'string' || typeof password !== 'string' || typeof name !== 'string') return err('Missing required fields', 400);
      const id = userId.trim().toUpperCase();
      const cleanName = name.trim();
      if (!/^[A-Z0-9_]{3,20}$/.test(id)) return err('User ID must be 3-20 letters, numbers or underscores', 400);
      if (password.length < 6 || password.length > 128) return err('Password must be 6-128 characters', 400);
      if (cleanName.length < 1 || cleanName.length > 40) return err('Name must be 1-40 characters', 400);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : '';
      if (!EMAIL_RE.test(email)) return err('Please enter a valid email address', 400);
      const mobile = cleanMobile(body.mobile);
      if (!MOBILE_RE.test(mobile)) return err('Please enter a valid mobile number (10 digits or more)', 400);
      const terms = typeof body.terms === 'string' ? body.terms.slice(0, 20) : '';
      if (!terms) return err('Please agree to the Terms and conditions', 400);
      if (this.users[id]) return err('User ID already exists', 409);
      const user: User = {
        userId: id,
        name: cleanName,
        avatar: cleanName.charAt(0).toUpperCase(),
        passwordHash: await hashPassword(password),
        regEmail: email,
        mobile,
        terms: { version: terms, at: Date.now(), place: placeOf(req) },
        friends: [],
        createdAt: Date.now(),
        trustedDevices: deviceId.length >= 8 ? [deviceId] : [],
        loginLog: [{ at: Date.now(), label: deviceLabel(req.headers.get('user-agent') || ''), place: placeOf(req), ok: true, ...geoOf(req) }]
      };
      this.nameDevice(user, deviceId, deviceLabel(req.headers.get('user-agent') || ''));
      this.users[id] = user;
      this.saveUser(user);
      this.syncAdminFriends();
      this.syncBroadcasts();
      if (id !== this.adminId && this.users[this.adminId]) this.emitTo([this.adminId], 'friend-added', this.friendView(user));
      return withDevCookie(json({ token: await signToken(this.secret, id), user: this.selfUser(user) }), deviceId);
    }

    if (req.method === 'POST' && path === '/api/login') {
      if (!this.rateLimit(req, path, 10, 60_000)) return err('Too many attempts, try again in a minute', 429);
      const { userId, password } = body;
      if (typeof userId !== 'string' || typeof password !== 'string') return err('Missing credentials', 400);
      const user = this.users[userId.trim().toUpperCase()];
      if (!user) return err('Invalid User ID or password', 401);
      if (user.blocked) return err(BLOCKED_MSG, 403, { blocked: true });
      const sentId = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 64) : '';
      const cookieId = devCookieOf(req);
      // Prefer the long-lasting cookie: it survives when the phone wipes the app's storage.
      const deviceId = cookieId || sentId;
      if (deviceId.length < 8) return err('Please refresh the app and try again', 400);
      const label = deviceLabel(req.headers.get('user-agent') || '');
      const place = placeOf(req);
      const log = (ok: boolean) => {
        user.loginLog = [...(user.loginLog ?? []), { at: Date.now(), label, place, ok, ...geoOf(req) }].slice(-15);
      };
      const trusted = user.trustedDevices ?? [];
      const isAdminAcc = user.userId === this.adminId;
      // Lock only when the device really changes. The same device is recognised by its id (from storage or cookie),
      // or, if the phone forgot that id, by the same phone type and browser as a registered device.
      // On iPhone/iPad, Safari, the Home Screen app and other browsers all run on the same phone engine:
      // treat them as one device type, so moving between them never locks the ID.
      const family = (l: string) => (l.startsWith('iPhone/iPad') ? 'iPhone/iPad' : l);
      const sameType = trusted.some(d => { const n = user.deviceNames?.[d]?.label; return !!n && family(n) === family(label); });
      const known = trusted.length === 0 || isAdminAcc || trusted.includes(deviceId) || trusted.includes(sentId) || sameType;
      const lock = user.lock;
      const codeLive = !!(lock?.code && lock.codeExp && lock.codeExp > Date.now() && (lock.tries ?? 0) < CODE_TRIES);
      const LOCKED_MSG = 'This ID is locked because someone tried to open it on a new device. Ask for a code from your registered phone, or contact the admin.';
      const signIn = async () => {
        if (!trusted.includes(deviceId)) user.trustedDevices = [...trusted, deviceId].slice(-3);
        this.nameDevice(user, deviceId, label);
        log(true);
        this.saveUser(user);
        return withDevCookie(json({ token: await signToken(this.secret, user.userId), user: { ...this.selfUser(user), photoUrl: await this.photoUrlOf(user) } }), deviceId);
      };

      // Admin recovery: if the setting ADMIN_RECOVERY_KEY is set in Cloudflare, typing it as the admin's password
      // opens the admin account once; the admin must then choose a new password. Delete the setting afterwards.
      const recovery = (ENV.ADMIN_RECOVERY_KEY || '').trim();
      if (isAdminAcc && recovery.length >= 12 && password === recovery) {
        user.passwordHash = await hashPassword(recovery);
        user.mustChangePassword = true;
        return signIn();
      }

      // A login code from the admin works on any device, and that device becomes registered.
      if (lock && codeLive && password.trim().toUpperCase() === lock.code) {
        user.lock = undefined;
        user.pendingDevice = undefined;
        // The code stays the temporary password until they pick their own on the next screen.
        user.passwordHash = await hashPassword(lock.code!);
        user.mustChangePassword = true;
        return signIn();
      }
      if (lock) {
        // Locked: the old password no longer works. Only the code opens it.
        if (lock.code && codeLive) lock.tries = (lock.tries ?? 0) + 1;
        log(false);
        this.saveUser(user);
        if (lock.code && !codeLive) return err('Your login code has expired or was typed wrong too many times. Ask the admin for a new one.', 423, { locked: true });
        return err(lock.code ? 'Wrong code. Type the 6-character code exactly as it was sent.' : LOCKED_MSG, 423, { locked: true });
      }
      // A device that is not registered: lock the ID straight away (right or wrong password) and reset the password.
      if (!known) {
        user.lock = { at: Date.now(), label, place };
        user.passwordHash = await hashPassword(hex(24));
        user.pendingDevice = undefined;
        log(false);
        this.saveUser(user);
        this.emitTo([user.userId], 'device-request', { label, place, at: Date.now() });
        this.pushTo(user.userId, { kind: 'message', title: 'Kite ID locked', body: `Someone tried to open your ID on ${label} near ${place}. Open Kite on this phone to request a code.`, tag: 'security' }, true);
        if (this.users[this.adminId]) this.pushTo(this.adminId, { kind: 'message', title: 'ID locked', body: `${user.name} (${user.userId}): login tried on a new device near ${place}.`, tag: 'security-admin' });
        return err(LOCKED_MSG, 423, { locked: true });
      }
      if (!(await verifyPassword(password, user.passwordHash))) {
        log(false);
        this.saveUser(user);
        return err('Invalid User ID or password', 401);
      }
      return signIn();
    }

    if (req.method === 'POST' && path === '/api/login-status') {
      if (!this.rateLimit(req, path, 90, 60_000)) return err('Too many attempts, try again in a minute', 429);
      const user = typeof body.userId === 'string' ? this.users[body.userId.trim().toUpperCase()] : undefined;
      const p = user?.pendingDevice;
      if (!user || !p || p.reqId !== body.requestId || p.deviceId !== body.deviceId) return json({ status: 'expired' });
      if (user.blocked) return err(BLOCKED_MSG, 403, { blocked: true });
      if (Date.now() - p.at > PENDING_MS) {
        user.pendingDevice = undefined;
        this.saveUser(user);
        return json({ status: 'expired' });
      }
      if (p.status === 'wait') return json({ status: 'wait' });
      user.pendingDevice = undefined;
      if (p.status === 'no') {
        this.saveUser(user);
        return json({ status: 'denied' });
      }
      user.trustedDevices = [...(user.trustedDevices ?? []), p.deviceId].slice(-3);
      this.saveUser(user);
      return json({ status: 'ok', token: await signToken(this.secret, user.userId), user: { ...this.selfUser(user), photoUrl: await this.photoUrlOf(user) } });
    }

    if (req.method === 'POST' && path === '/api/appeal') {
      if (!this.rateLimit(req, path, 5, 60_000)) return err('Too many attempts, try again in a minute', 429);
      const { userId, password, message } = body;
      const user = typeof userId === 'string' ? this.users[userId.trim().toUpperCase()] : undefined;
      if (!user || typeof password !== 'string' || !(await verifyPassword(password, user.passwordHash)) || !user.blocked) {
        return err('Could not send the appeal. Check your User ID and password.', 400);
      }
      const text = typeof message === 'string' ? message.trim().slice(0, 500) : '';
      if (!text) return err('Write a short message first', 400);
      user.appeal = { at: Date.now(), message: text };
      this.saveUser(user);
      return json({ ok: true });
    }

    // --- login needed ---
    const a = await this.auth(req);
    if (a instanceof Response) return a;
    const me = a;

    if (req.method === 'GET' && path === '/api/device/pending') {
      // Shown on a registered phone: is this ID locked, was a code asked for, and the code once the admin sends it.
      const l = me.lock;
      if (!l) return json({ lock: null });
      const live = !!(l.code && l.codeExp && l.codeExp > Date.now() && (l.tries ?? 0) < CODE_TRIES);
      return json({ lock: { at: l.at, label: l.label, place: l.place, requestedAt: l.requestedAt ?? null, code: live ? l.code : null, codeExp: live ? l.codeExp : null, expired: !!l.code && !live, hasEmail: !!me.regEmail } });
    }
    if (req.method === 'POST' && path === '/api/lock/request') {
      if (!this.rateLimit(req, path, 5, 60_000)) return err('Too many attempts, try again in a minute', 429);
      if (!me.lock) return json({ ok: true });
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : '';
      if (email) {
        if (!EMAIL_RE.test(email)) return err('Please enter a valid email address', 400);
        me.regEmail = email;
      }
      if (!me.regEmail) return err('Please enter your email address first', 400);
      me.lock.requestedAt = Date.now();
      this.saveUser(me);
      if (this.users[this.adminId]) {
        this.emitTo([this.adminId], 'device-request', {});
        this.pushTo(this.adminId, { kind: 'message', title: 'Login code requested', body: `${me.name} (${me.userId}) asked for a login code.`, tag: 'security-admin' });
      }
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/api/contact') {
      // Email and mobile, asked once from people who signed up before they were required.
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 120) : '';
      const mobile = cleanMobile(body.mobile);
      if (!EMAIL_RE.test(email)) return err('Please enter a valid email address', 400);
      if (!MOBILE_RE.test(mobile)) return err('Please enter a valid mobile number (10 digits or more)', 400);
      me.regEmail = email;
      me.mobile = mobile;
      this.saveUser(me);
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/api/location') {
      const lat = Number(body.lat);
      const lng = Number(body.lng);
      const acc = Number(body.acc);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return err('Bad location', 400);
      me.loc = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, acc: Number.isFinite(acc) ? Math.round(acc) : 0, at: Date.now() };
      this.saveUser(me);
      return json({ ok: true });
    }
    if (req.method === 'GET' && path === '/api/lookup') {
      // For contact cards: the name of any User ID.
      const u = this.users[(url.searchParams.get('id') || '').trim().toUpperCase()];
      if (!u || u.blocked) return err('No account with this User ID', 404);
      return json({ user: { userId: u.userId, name: u.name, avatar: u.avatar } });
    }
    if (req.method === 'POST' && path === '/api/password') {
      const { oldPassword, newPassword } = body;
      if (typeof oldPassword !== 'string' || typeof newPassword !== 'string') return err('Missing fields', 400);
      if (!(await verifyPassword(oldPassword, me.passwordHash))) return err('Your current password is wrong', 400);
      if (newPassword.length < 6 || newPassword.length > 128) return err('New password must be 6-128 characters', 400);
      me.passwordHash = await hashPassword(newPassword);
      me.mustChangePassword = false;
      this.saveUser(me);
      return json({ ok: true });
    }

    // --- admin only: Office accounts ---
    if (path.startsWith('/api/admin/')) {
      if (me.userId !== this.adminId) return err('Only the admin can do this', 403);
      if (req.method === 'GET' && path === '/api/admin/accounts') {
        const rows = Object.values(this.users)
          .filter(u => u.userId !== this.adminId)
          .map(u => {
            const ok = [...(u.loginLog ?? [])].reverse().find(l => l.ok);
            return {
              userId: u.userId, name: u.name, createdAt: u.createdAt, blocked: !!u.blocked, phone: u.phone ?? '', email: u.regEmail ?? '', bizEmail: u.email ?? '',
              birthday: u.birthday ?? '', lastLogin: ok?.at ?? null, lastDevice: ok?.label ?? '', lastPlace: ok?.place ?? '',
              devices: (u.trustedDevices ?? []).length, waiting: !!(u.pendingDevice && u.pendingDevice.status === 'wait'), mustChange: !!u.mustChangePassword,
              lock: u.lock ? { at: u.lock.at, label: u.lock.label, place: u.lock.place, requestedAt: u.lock.requestedAt ?? null, sentAt: u.lock.sentAt ?? null } : null,
              loc: u.loc ?? null,
              mobile: u.mobile ?? '',
              deviceList: (u.trustedDevices ?? []).map(d => u.deviceNames?.[d] ?? { label: 'Registered before names were saved', at: 0 })
            };
          })
          .sort((a, b) => b.createdAt - a.createdAt);
        return json({ accounts: rows });
      }
      if (req.method === 'GET' && path === '/api/admin/stats') {
        const week = Date.now() - 7 * 24 * 3600 * 1000;
        const states = new Map<string, { users: number; active: number; cities: Map<string, number> }>();
        let total = 0;
        let unknown = 0;
        for (const u of Object.values(this.users)) {
          if (u.userId === this.adminId) continue;
          total++;
          const last = [...(u.loginLog ?? [])].reverse().find(l => l.ok && (l.state || l.city));
          const seen = [...(u.loginLog ?? [])].reverse().find(l => l.ok)?.at ?? 0;
          if (!last) {
            unknown++;
            continue;
          }
          const st = last.state || 'Unknown state';
          const row = states.get(st) ?? { users: 0, active: 0, cities: new Map() };
          row.users++;
          if (seen >= week) row.active++;
          const city = last.city || 'Unknown city';
          row.cities.set(city, (row.cities.get(city) ?? 0) + 1);
          states.set(st, row);
        }
        const out = [...states.entries()]
          .map(([state, r]) => ({ state, users: r.users, active: r.active, cities: [...r.cities.entries()].map(([city, n]) => ({ city, users: n })).sort((a, b) => b.users - a.users) }))
          .sort((a, b) => b.users - a.users);
        return json({ total, unknown, states: out });
      }
      if (req.method === 'POST' && path === '/api/admin/accounts') {
        const id = typeof body.userId === 'string' ? body.userId.trim().toUpperCase() : '';
        const nm = typeof body.name === 'string' ? body.name.trim() : '';
        const pw = typeof body.password === 'string' ? body.password : '';
        if (!/^[A-Z0-9_]{3,20}$/.test(id)) return err('User ID must be 3-20 letters, numbers or underscores', 400);
        if (nm.length < 1 || nm.length > 40) return err('Name must be 1-40 characters', 400);
        if (pw.length < 6 || pw.length > 128) return err('Password must be 6-128 characters', 400);
        if (this.users[id]) return err('User ID already exists', 409);
        const u: User = { userId: id, name: nm, avatar: nm.charAt(0).toUpperCase(), passwordHash: await hashPassword(pw), friends: [], createdAt: Date.now(), trustedDevices: [] };
        this.users[id] = u;
        this.saveUser(u);
        this.syncAdminFriends();
        this.syncBroadcasts();
        return json({ ok: true, userId: id });
      }
      if (req.method === 'POST' && path === '/api/admin/reset-password') {
        const t = typeof body.userId === 'string' ? this.users[body.userId.trim().toUpperCase()] : undefined;
        if (!t || t.userId === this.adminId) return err('No such user', 404);
        const pw = tempPassword();
        t.passwordHash = await hashPassword(pw);
        t.mustChangePassword = true;
        this.saveUser(t);
        return json({ password: pw });
      }
      if (req.method === 'POST' && path === '/api/admin/send-code') {
        // After checking the person, the admin makes a 6-character code. It appears on their registered phone,
        // and the admin can also send it by email or SMS. It works as a one-time password on any device.
        const t = typeof body.userId === 'string' ? this.users[body.userId.trim().toUpperCase()] : undefined;
        if (!t || t.userId === this.adminId) return err('No such user', 404);
        const code = loginCode();
        const now = Date.now();
        t.lock = { ...(t.lock ?? { at: now, label: 'Locked by the admin', place: '' }), code, codeExp: now + CODE_MS, tries: 0, sentAt: now };
        t.passwordHash = await hashPassword(hex(24));
        t.pendingDevice = undefined;
        this.saveUser(t);
        this.emitTo([t.userId], 'device-request', {});
        this.pushTo(t.userId, { kind: 'message', title: 'Your Kite login code is ready', body: 'Open Kite on this phone to see it.', tag: 'security' }, true);
        return json({ code, expires: now + CODE_MS, email: t.regEmail ?? '', phone: t.mobile || t.phone || '', name: t.name });
      }
      if (req.method === 'POST' && path === '/api/admin/reset-devices') {
        const t = typeof body.userId === 'string' ? this.users[body.userId.trim().toUpperCase()] : undefined;
        if (!t) return err('No such user', 404);
        t.trustedDevices = [];
        t.pendingDevice = undefined;
        this.saveUser(t);
        return json({ ok: true });
      }
      // Other admin addresses (Moderation: accounts, delete, reports, blocked) are handled further down.
    }

    if (req.method === 'GET' && path === '/api/me') return json({ user: { ...this.selfUser(me), photoUrl: await this.photoUrlOf(me) } });

    if (req.method === 'GET' && path === '/api/friends') {
      const list = me.friends.map(id => this.users[id]).filter(Boolean);
      return json({
        friends: await Promise.all(
          list.map(async u =>
            u.userId === this.adminId && me.userId !== this.adminId
              ? { ...this.friendView(u), name: 'System Broadcast', avatar: '📢', photoUrl: null }
              : { ...this.friendView(u), photoUrl: await this.photoUrlOf(u), pinOrder: (me.pinnedChats ?? []).indexOf(u.userId), prefs: me.chatPrefs?.[u.userId] ?? {} }
          )
        )
      });
    }

    if (req.method === 'POST' && path === '/api/friends') {
      const friendId = typeof body.friendId === 'string' ? body.friendId.trim().toUpperCase() : '';
      const target = this.users[friendId];
      if (!target) return err('No user with that ID', 404);
      if (target.userId === me.userId) return err('You cannot add yourself', 400);
      if (me.friends.includes(target.userId)) return err('Already in your friends list', 400);
      me.friends.push(target.userId);
      if (!target.friends.includes(me.userId)) target.friends.push(me.userId);
      this.saveUser(me);
      this.saveUser(target);
      this.emitTo([target.userId], 'friend-added', this.friendView(me));
      return json({ friend: { ...this.friendView(target), photoUrl: await this.photoUrlOf(target) } });
    }

    if (req.method === 'GET' && path === '/api/messages') {
      // "Clear chat": leave out messages up to the time this person cleared that chat.
      const prefs = me.chatPrefs ?? {};
      return json({
        messages: this.messagesFor(me.userId).filter(m => {
          const other = m.senderId === me.userId ? m.recipientId : m.senderId;
          const cut = prefs[other]?.clearedAt;
          return !cut || m.timestamp > cut;
        })
      });
    }

    if (req.method === 'GET' && path === '/api/push/key') return json({ key: this.vapid?.pub ?? null });
    if (req.method === 'POST' && path === '/api/push/test') {
      // "Alert check" test: sends this person an alert to every phone they registered for alerts.
      if (!this.rateLimit(req, path, 5, 60_000)) return err('Too many tests, try again in a minute', 429);
      if (!this.vapid) return err('The server has no alert keys set up', 503);
      if (!(me.pushSubs ?? []).length) return err('This phone is not registered for alerts yet. Tap "Fix registration".', 400);
      this.pushTo(me.userId, { kind: 'message', title: 'Kite test alert', body: 'Alerts are working on this phone 🎉', tag: 'test' });
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/api/translate') {
      const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 2000) : '';
      const to = typeof body?.to === 'string' ? body.to : '';
      const name = LANGS[to];
      if (!text || !name) return err('Invalid request', 400);
      if (!this.rateLimit(req, '/api/translate', 90, 60_000)) return err('Too many translations. Wait a moment.', 429);
      let out = '';
      const ai = (this.env as any).AI;
      if (ai) {
        try {
          const r = await ai.run('@cf/meta/llama-3.1-8b-instruct', {
            messages: [
              { role: 'system', content: `You are a translator. Translate the user's message into ${name}. Keep symbols such as * _ ~ \` unchanged. If it is already in ${name}, return it as it is. Reply with the translation only, no notes, no quotes.` },
              { role: 'user', content: text }
            ],
            max_tokens: 900
          });
          out = String(r?.response ?? '').trim();
        } catch (e) {
          console.error('translate (AI) failed', e);
        }
      }
      if (!out) {
        try {
          const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 450))}&langpair=${encodeURIComponent('Autodetect|' + to)}`);
          const j: any = await r.json();
          out = String(j?.responseData?.translatedText ?? '').trim();
        } catch (e) {
          console.error('translate (fallback) failed', e);
        }
      }
      if (!out) return err('Could not translate right now', 503);
      return json({ text: out });
    }
    if (req.method === 'POST' && path === '/api/style') {
      const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : undefined);
      const font = typeof body?.font === 'string' && ['nunito', 'lora', 'caveat', 'poppins'].includes(body.font) ? body.font : undefined;
      me.style = { color: hex(body?.color), font, accent: hex(body?.accent), share: body?.share !== false };
      this.saveUser(me);
      this.emitTo(me.friends, 'profile-updated', { userId: me.userId });
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/api/push/subscribe') {
      const sub = body?.subscription;
      if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') {
        return err('Invalid subscription', 400);
      }
      const list = (me.pushSubs ?? []).filter(s => s.endpoint !== sub.endpoint);
      list.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
      me.pushSubs = list.slice(-5);
      this.saveUser(me);
      return json({ ok: true });
    }
    if (path.startsWith('/api/push/')) return json({ ok: true });

    if (req.method === 'GET' && path === '/api/ice') {
      return json({ iceServers: await this.iceServers() });
    }

    if (req.method === 'POST' && path === '/api/broadcast') {
      if (me.userId !== this.adminId) return err('Only the admin can send broadcasts', 403);
      if (!this.rateLimit(req, path, 20, 60_000)) return err('Too many attempts, try again in a minute', 429);
      const text = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : '';
      // Optional attachment, uploaded first with kind "broadcast". Everyone gets the same file; it is kept in storage.
      let attach: { key: string; name: string; size: number; mime: string } | null = null;
      const f = body.file;
      if (f) {
        if (!r2Enabled || typeof f.key !== 'string' || !f.key.startsWith('broadcast/')) return err('Invalid attachment', 400);
        const info = await head(f.key).catch(() => null);
        if (!info) return err('Attachment not found. Please try again.', 400);
        attach = {
          key: f.key,
          name: String(f.name ?? 'file').replace(/[\\/\0\r\n"]/g, '_').trim().slice(0, 120) || 'file',
          size: info.size,
          mime: info.type
        };
      }
      if (!text && !attach) return err('Write a message or attach a file first', 400);
      this.syncAdminFriends();
      const broadcastId = uuid();
      let sent = 0;
      for (const u of Object.values(this.users)) {
        if (u.userId === me.userId) continue;
        const id = uuid();
        const msg: Message = {
          id,
          senderId: me.userId,
          recipientId: u.userId,
          message: text,
          timestamp: Date.now(),
          status: this.isOnline(u.userId) ? 'received' : 'sent',
          reactions: {},
          broadcast: true,
          broadcastId,
          ...(attach
            ? { file: { id: `bc:${id}`, name: attach.name, size: attach.size, gone: false, permanent: true }, bcKey: attach.key, bcMime: attach.mime }
            : {})
        };
        this.addMessage(msg);
        this.emitTo([u.userId, me.userId], 'chat-message', msg);
        if (!this.isOnline(u.userId)) this.pushTo(u.userId, { kind: 'message', title: 'System Broadcast', body: 'New update from Kite', tag: 'msg-' + me.userId });
        sent++;
      }
      return json({ sent });
    }

    const bcf = path.match(/^\/api\/broadcast\/file\/([^/]+)$/);
    if (req.method === 'GET' && bcf) {
      const m = this.index.get(decodeURIComponent(bcf[1]));
      if (!m || !m.bcKey || !m.file || (m.senderId !== me.userId && m.recipientId !== me.userId)) return err('Not found', 404);
      try {
        return json({ url: await signGet(m.bcKey, { expiresIn: 600, downloadName: m.file.name }), name: m.file.name });
      } catch {
        return err('Could not prepare the download', 500);
      }
    }

    if (req.method === 'GET' && path === '/api/settings') return json({ settings: me.settings ?? {} });
    if (req.method === 'POST' && path === '/api/settings') {
      // Personalise settings from the phone. Only small "kite-…" values are kept, never login details.
      const inp = body.settings && typeof body.settings === 'object' ? (body.settings as Record<string, unknown>) : {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(inp).slice(0, 60)) {
        if (/^kite-[a-z0-9-]{1,80}$/i.test(k) && typeof v === 'string' && v.length <= 4000) out[k] = v;
      }
      me.settings = out;
      this.saveUser(me);
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/api/chats/prefs') {
      // Long-press menu: Clear, Hide, Archive, Silent notice, Mute calls. Only changes things for this person.
      const friendId = typeof body.friendId === 'string' ? body.friendId : '';
      if (!this.users[friendId] || !me.friends.includes(friendId)) return err('Invalid chat', 400);
      const cur = { ...(me.chatPrefs?.[friendId] ?? {}) };
      if (typeof body.archived === 'boolean') cur.archived = body.archived || undefined;
      if (typeof body.silent === 'boolean') cur.silent = body.silent || undefined;
      if (typeof body.muteCalls === 'boolean') cur.muteCalls = body.muteCalls || undefined;
      if (body.clear === true) cur.clearedAt = Date.now();
      if (body.hide === true) cur.hiddenAt = Date.now();
      if (body.hide === false) cur.hiddenAt = undefined;
      me.chatPrefs = { ...(me.chatPrefs ?? {}), [friendId]: cur };
      this.saveUser(me);
      return json({ ok: true, prefs: cur });
    }
    if (req.method === 'POST' && path === '/api/chats/unfriend') {
      const friendId = typeof body.friendId === 'string' ? body.friendId : '';
      const other = this.users[friendId];
      if (!other || friendId === this.adminId || !me.friends.includes(friendId)) return err('Invalid chat', 400);
      me.friends = me.friends.filter(id => id !== friendId);
      other.friends = other.friends.filter(id => id !== me.userId);
      me.pinnedChats = (me.pinnedChats ?? []).filter(id => id !== friendId);
      other.pinnedChats = (other.pinnedChats ?? []).filter(id => id !== me.userId);
      if (me.chatPrefs?.[friendId]) delete me.chatPrefs[friendId];
      this.saveUser(me);
      this.saveUser(other);
      this.emitTo([me.userId], 'friend-removed', { userId: friendId });
      this.emitTo([friendId], 'friend-removed', { userId: me.userId });
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/api/chats/pin') {
      const { friendId, pinned } = body;
      if (typeof friendId !== 'string' || !this.areFriends(me.userId, friendId) || friendId === this.adminId) return err('Invalid chat', 400);
      const list = (me.pinnedChats ?? []).filter(id => id !== friendId);
      if (pinned) {
        if (list.length >= 3) return err('You can pin up to 3 chats. Unpin one first.', 400);
        list.push(friendId);
      }
      me.pinnedChats = list;
      this.saveUser(me);
      return json({ ok: true });
    }

    const pin = path.match(/^\/api\/messages\/([^/]+)\/pin$/);
    if (req.method === 'POST' && pin) {
      const m = this.index.get(decodeURIComponent(pin[1]));
      if (!m || (m.senderId !== me.userId && m.recipientId !== me.userId)) return err('Not found', 404);
      const want = !!body.pinned;
      if (want && !m.pinned) {
        const same = (x: Message) =>
          (x.senderId === m.senderId && x.recipientId === m.recipientId) || (x.senderId === m.recipientId && x.recipientId === m.senderId);
        if (this.messages.filter(x => x.pinned && same(x)).length >= 3) return err('You can pin up to 3 messages in a chat. Unpin one first.', 400);
      }
      if (want) m.pinned = true;
      else delete m.pinned;
      this.saveMsg(m);
      this.emitTo([m.senderId, m.recipientId], 'message-updated', m);
      return json({ ok: true });
    }

    // Pictures, files, profiles, stories, reels, Kite Network, moderation.
    const rest = path.replace(/^\/api/, '');
    const query: Record<string, string> = {};
    url.searchParams.forEach((v, k) => (query[k] = v));
    const ctx = { headers: req.headers, body, query, ip: req.headers.get('cf-connecting-ip') || '' };
    for (const r of this.routers) {
      const out = r.handle(req.method, rest, ctx);
      if (out) return out;
    }
    return err('Not found', 404);
  }

  // ---------- live connection ----------

  async openSocket(req: Request, url: URL): Promise<Response> {
    if (req.headers.get('upgrade') !== 'websocket') return err('Expected a WebSocket', 426);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    const uid = await verifyToken(this.secret, url.searchParams.get('token'));
    const user = uid ? this.users[uid] : undefined;
    if (!user || user.blocked) {
      server.accept();
      server.close(4401, 'unauthorized');
      return new Response(null, { status: 101, webSocket: client } as any);
    }
    this.ctx.acceptWebSocket(server, ['u:' + user.userId]);
    server.serializeAttachment({ uid: user.userId, cid: uuid() });
    this.onConnect(server, user);
    return new Response(null, { status: 101, webSocket: client } as any);
  }

  onConnect(ws: WebSocket, user: User) {
    const { cid } = ws.deserializeAttachment() as { cid: string };
    ws.send(JSON.stringify({ e: '$id', d: cid }));
    // First connection of this person: tell their friends they are online.
    if (this.socketsOf(user.userId).length === 1) {
      this.emitTo(user.friends, 'presence-update', { userId: user.userId, isOnline: true });
    }
    // Anything sent while they were away is now delivered.
    const delivered = new Map<string, string[]>();
    for (const m of this.messages) {
      if (m.recipientId === user.userId && m.status === 'sent') {
        m.status = 'received';
        this.saveMsg(m);
        delivered.set(m.senderId, [...(delivered.get(m.senderId) ?? []), m.id]);
      }
    }
    for (const [senderId, ids] of delivered) this.emitTo([senderId], 'message-status-update', { messageIds: ids, status: 'received' });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string') return;
    let f: { e?: string; d?: any; i?: number };
    try {
      f = JSON.parse(raw);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as { uid: string } | null;
    const me = att && this.users[att.uid];
    if (!me || me.blocked || typeof f.e !== 'string') return;
    const d = f.d ?? {};
    const reply = (r: unknown) => typeof f.i === 'number' && ws.send(JSON.stringify({ a: f.i, d: r }));

    switch (f.e) {
      case 'chat-message': {
        const { recipientId, message } = d;
        if (typeof recipientId !== 'string' || typeof message !== 'string') return;
        const text = message.trim().slice(0, 2000);
        if (!text || !this.areFriends(me.userId, recipientId)) return;
        const msg: Message = {
          id: uuid(),
          senderId: me.userId,
          recipientId,
          message: text,
          timestamp: Date.now(),
          status: this.isOnline(recipientId) ? 'received' : 'sent',
          reactions: {}
        };
        if (d.forwarded === true) msg.forwarded = true;
        // An answer to an earlier message in this same chat: keep a short copy of what it answered.
        const orig = typeof d.replyTo === 'string' ? this.index.get(d.replyTo) : undefined;
        if (orig && !orig.deleted && ((orig.senderId === me.userId && orig.recipientId === recipientId) || (orig.senderId === recipientId && orig.recipientId === me.userId))) {
          msg.replyTo = { id: orig.id, senderId: orig.senderId, text: (orig.file ? `File: ${orig.file.name}` : orig.message).slice(0, 120) };
        }
        this.addMessage(msg);
        this.emitTo([recipientId, me.userId], 'chat-message', msg);
        if (!this.isOnline(recipientId)) this.pushTo(recipientId, { kind: 'message', title: me.name, body: 'New message', tag: 'msg-' + me.userId, silent: !!this.prefOf(recipientId, me.userId).silent });
        return;
      }
      case 'mark-messages-read': {
        const { friendId } = d;
        if (typeof friendId !== 'string') return;
        const ids: string[] = [];
        for (const m of this.messages) {
          if (m.senderId === friendId && m.recipientId === me.userId && m.status !== 'read') {
            m.status = 'read';
            this.saveMsg(m);
            ids.push(m.id);
          }
        }
        if (ids.length) this.emitTo([friendId], 'message-status-update', { messageIds: ids, status: 'read' });
        return;
      }
      case 'typing': {
        const { recipientId, isTyping } = d;
        if (typeof recipientId !== 'string' || !this.areFriends(me.userId, recipientId)) return;
        this.emitTo([recipientId], 'typing', { senderId: me.userId, isTyping: !!isTyping });
        return;
      }
      case 'edit-message': {
        const { messageId, message } = d;
        if (typeof messageId !== 'string' || typeof message !== 'string') return;
        const msg = this.index.get(messageId);
        const text = message.trim().slice(0, 2000);
        if (!msg || !text || msg.senderId !== me.userId || msg.file || msg.broadcast || msg.deleted) return;
        if (text === msg.message) return;
        msg.message = text;
        msg.edited = true;
        this.saveMsg(msg);
        this.emitTo([msg.senderId, msg.recipientId], 'message-edited', { messageId, message: text });
        return;
      }
      case 'delete-message': {
        const { messageId, scope } = d;
        if (typeof messageId !== 'string') return;
        const msg = this.index.get(messageId);
        if (!msg || (msg.senderId !== me.userId && msg.recipientId !== me.userId)) return;
        if (scope === 'all') {
          if (msg.senderId !== me.userId || msg.broadcast || msg.file) return;
          msg.deleted = true;
          msg.message = '';
          msg.pinned = false;
          msg.reactions = {};
          this.saveMsg(msg);
          this.emitTo([msg.senderId, msg.recipientId], 'message-deleted', { messageId, scope: 'all' });
        } else {
          msg.hiddenFor = [...new Set([...(msg.hiddenFor ?? []), me.userId])];
          this.saveMsg(msg);
          this.emitTo([me.userId], 'message-deleted', { messageId, scope: 'me', userId: me.userId });
        }
        return;
      }
      case 'message-reaction': {
        const { messageId, reaction } = d;
        if (typeof messageId !== 'string' || typeof reaction !== 'string') return;
        const msg = this.index.get(messageId);
        if (!msg || (msg.senderId !== me.userId && msg.recipientId !== me.userId)) return;
        if (reaction === '') delete msg.reactions[me.userId];
        else msg.reactions[me.userId] = reaction.slice(0, 8);
        this.saveMsg(msg);
        this.emitTo([msg.senderId, msg.recipientId], 'message-reaction-update', { messageId, reactions: msg.reactions });
        return;
      }
      case 'call-invite': {
        const { recipientId, roomId, type } = d;
        if (typeof recipientId !== 'string' || typeof roomId !== 'string' || !/^CALL-[A-Za-z0-9-]{8,64}$/.test(roomId)) {
          return reply({ ok: false, error: 'Invalid call' });
        }
        if (!this.areFriends(me.userId, recipientId)) return reply({ ok: false, error: 'Not a friend' });
        if (recipientId === this.adminId) return reply({ ok: false, error: 'Calls are not available in System Broadcast' });
        const callee = this.users[recipientId];
        const offline = !this.isOnline(recipientId);
        if (offline && !callee.pushSubs?.length) {
          return reply({ ok: false, error: `${callee.name} is offline and has not allowed notifications, so cannot be called now` });
        }
        if (this.userInRoom(recipientId)) return reply({ ok: false, error: `${callee.name} is busy` });
        if (this.callOf(roomId)) return reply({ ok: false, error: 'Invalid call' });
        const callType = type === 'audio' ? 'audio' : 'video';
        this.calls.set(roomId, { callerId: me.userId, calleeId: recipientId, type: callType });
        // The callee's app is closed: wake the phone. The call rings when they open the notification.
        if (offline) {
          this.pushTo(recipientId, { kind: 'call', title: `${me.name} is calling`, body: callType === 'audio' ? 'Incoming voice call. Tap to answer.' : 'Incoming video call. Tap to answer.', tag: 'call-' + roomId, silent: !!this.prefOf(recipientId, me.userId).muteCalls }, true);
        }
        this.emitTo([recipientId], 'incoming-call', {
          roomId,
          callerId: me.userId,
          callerName: me.name,
          type: type === 'audio' ? 'audio' : 'video'
        });
        return reply({ ok: true });
      }
      case 'check-calls': {
        // Someone opened the app (maybe from a call notification): ring for any call still waiting for them.
        for (const w of this.ctx.getWebSockets()) {
          const a = this.attOf(w);
          if (!a.roomId || !a.call || a.call.calleeId !== me.userId) continue;
          if (this.roomMembers(a.roomId).length !== 1) continue;
          this.emitTo([me.userId], 'incoming-call', {
            roomId: a.roomId,
            callerId: a.call.callerId,
            callerName: this.users[a.call.callerId]?.name ?? 'Someone',
            type: a.call.type === 'audio' ? 'audio' : 'video'
          });
        }
        return;
      }
      case 'call-decline': {
        const call = typeof d.roomId === 'string' ? this.callOf(d.roomId) : undefined;
        if (!call || call.calleeId !== me.userId) return;
        this.emitTo([call.callerId], 'call-declined', { roomId: d.roomId, name: me.name });
        this.emitTo([me.userId], 'call-cancelled', { roomId: d.roomId });
        return;
      }
      case 'call-cancel': {
        const call = typeof d.roomId === 'string' ? this.callOf(d.roomId) : undefined;
        if (!call || call.callerId !== me.userId) return;
        this.emitTo([call.calleeId], 'call-cancelled', { roomId: d.roomId });
        return;
      }
      case 'join-room': {
        const { roomId } = d;
        const call = typeof roomId === 'string' ? this.callOf(roomId) : undefined;
        if (!call || (call.callerId !== me.userId && call.calleeId !== me.userId)) {
          return reply({ ok: false, error: 'Call is no longer available' });
        }
        this.leaveRoom(ws, true);
        const members = this.roomMembers(roomId);
        if (members.length >= 2) return reply({ ok: false, error: 'Call is full' });
        const peers = members.map(w => this.attOf(w).cid);
        ws.serializeAttachment({ ...this.attOf(ws), roomId, call });
        return reply({ ok: true, peers });
      }
      case 'leave-room':
        this.leaveRoom(ws);
        return;
      case 'signal': {
        const a = this.attOf(ws);
        if (!a.roomId || typeof d.to !== 'string') return;
        const target = this.roomMembers(a.roomId).find(w => this.attOf(w).cid === d.to);
        if (!target) return;
        try {
          target.send(JSON.stringify({ e: 'signal', d: { from: a.cid, data: d.data } }));
        } catch {
          /* closed */
        }
        return;
      }
      default:
        return;
    }
  }

  webSocketClose(ws: WebSocket) {
    this.gone(ws);
  }
  webSocketError(ws: WebSocket) {
    this.gone(ws);
  }
  gone(ws: WebSocket) {
    this.leaveRoom(ws);
    const att = ws.deserializeAttachment() as { uid: string } | null;
    const me = att && this.users[att.uid];
    if (!me) return;
    if (!this.isOnline(me.userId, ws)) this.emitTo(me.friends, 'presence-update', { userId: me.userId, isOnline: false });
  }
}
