import { api, uploadToStorage } from './api.ts';
import { compressAudio, compressImage, compressVideo, mediaDuration } from './compress.ts';
import type { FeedPost } from './types.ts';

interface SignResponse {
  key: string;
  uploadUrl: string;
}

export interface MediaConfig {
  enabled: boolean;
  limits: {
    story: { imageBytes: number; videoBytes: number; audioBytes: number; maxMediaSec: number; ttlMs: number };
    reel: { videoBytes: number; maxVideoSec: number };
    share: { bytes: number; mediaOriginalBytes: number };
    quotaBytes: number;
  };
}

export type Phase = 'compressing' | 'uploading';
export type ProgressFn = (phase: Phase, p: number) => void;

export const phaseLabel = (phase: Phase) => (phase === 'compressing' ? 'Optimizing' : 'Uploading');

interface Prepared {
  blob: Blob;
  mime: string;
}

/** Compress any image/video/audio. Other file types are returned untouched. */
async function prepare(file: File, onProgress: ProgressFn): Promise<Prepared> {
  const type = file.type;
  if (type.startsWith('image/')) {
    onProgress('compressing', 0);
    const blob = await compressImage(file);
    onProgress('compressing', 1);
    return { blob, mime: blob.type || type };
  }
  if (type.startsWith('video/')) {
    const r = await compressVideo(file, p => onProgress('compressing', p));
    return { blob: r.blob, mime: r.mime };
  }
  if (type.startsWith('audio/')) {
    const r = await compressAudio(file, p => onProgress('compressing', p));
    return { blob: r.blob, mime: r.mime };
  }
  return { blob: file, mime: type || 'application/octet-stream' };
}

const isMedia = (f: File) => /^(image|video|audio)\//.test(f.type);
const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Send a file to a friend. Photos, videos and audio are compressed first; it is held in storage only until downloaded. */
export async function sendFileToFriend(file: File, recipientId: string, cfg: MediaConfig, onProgress: ProgressFn) {
  const limit = isMedia(file) ? cfg.limits.share.mediaOriginalBytes : cfg.limits.share.bytes;
  if (file.size > limit) throw new Error(`This file is too large. The limit is ${mb(limit)}.`);

  const { blob, mime } = await prepare(file, onProgress);
  if (blob.size > cfg.limits.share.bytes) throw new Error(`Still too large after compression (limit ${mb(cfg.limits.share.bytes)}).`);

  const name = blob === file ? file.name : file.name.replace(/\.[^.]+$/, '') + extensionFor(mime, file.name);
  const s = await api<SignResponse>('/api/media/sign', { kind: 'share', mime, size: blob.size, name, recipientId });
  await uploadToStorage(s.uploadUrl, blob, mime, p => onProgress('uploading', p));
  await api('/api/shares', { key: s.key, recipientId, name });
}

function extensionFor(mime: string, fallbackName: string) {
  if (mime === 'image/webp') return '.webp';
  if (mime === 'image/jpeg') return '.jpg';
  if (mime === 'video/mp4') return '.mp4';
  if (mime === 'audio/mp4') return '.m4a';
  const m = fallbackName.match(/\.[^.]+$/);
  return m ? m[0] : '';
}

/** Download a shared file, save it to the device, then tell the server to delete it from storage. */
/** True for photos, by file type or (older messages) by the file name. */
export const isPhotoFile = (f: { mime?: string; name: string }) =>
  f.mime ? /^image\/(jpeg|png|webp|gif|heic|heif|avif)$/i.test(f.mime) : /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(f.name);

/** True for videos, by file type or (older messages) by the file name. */
export const isVideoFile = (f: { mime?: string; name: string }) =>
  f.mime ? /^video\//i.test(f.mime) : /\.(mp4|m4v|mov|webm)$/i.test(f.name);

/** iPhone / iPad (newer iPads say "Macintosh" but have a touch screen). */
export const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const viewUrls = new Map<string, { url: string; name: string; mime: string; until: number }>();
const blobs = new Map<string, Blob>();

/** A short-lived link that shows a shared file inside the app (used for photo previews). */
export async function shareViewUrl(id: string) {
  const hit = viewUrls.get(id);
  if (hit && hit.until > Date.now()) return hit;
  const r = await api<{ url: string; name: string; mime?: string }>(`/api/shares/${id}/url?view=1`);
  const v = { url: r.url, name: r.name, mime: r.mime || '', until: Date.now() + 8 * 60 * 1000 };
  viewUrls.set(id, v);
  return v;
}

/** Downloads the shared file once and keeps it in memory, so "Save" on iPhone can open the share sheet at once. */
export async function shareBlob(id: string) {
  const hit = blobs.get(id);
  if (hit) return hit;
  const v = await shareViewUrl(id);
  const res = await fetch(v.url);
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  blobs.set(id, blob);
  return blob;
}

/** Thrown on iPhone when the photo was still loading: the next tap on Save opens the share sheet straight away. */
export const TAP_AGAIN = 'Your photo is ready. Tap Save again to put it in Photos.';

export async function downloadSharedFile(id: string) {
  // iPhone: open the share sheet ("Save Image" puts it in Photos) instead of a download that lands in Files.
  if (!id.startsWith('bc:') && isIOS() && 'share' in navigator) {
    const ready = blobs.has(id);
    const blob = await shareBlob(id);
    const v = await shareViewUrl(id);
    const file = new File([blob], v.name, { type: blob.type || v.mime || 'application/octet-stream' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        await api(`/api/shares/${id}/done`, {}).catch(() => {});
        return;
      } catch (e) {
        const n = (e as DOMException)?.name;
        if (n === 'AbortError') return; // they closed the share sheet
        if (n === 'NotAllowedError' && !ready) throw new Error(TAP_AGAIN);
      }
    }
    // Share sheet not available: open the file in a new tab, where it can be saved with a long press.
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    await api(`/api/shares/${id}/done`, {}).catch(() => {});
    return;
  }
  // Broadcast attachments (id starts with "bc:") stay available, so nothing is deleted afterwards.
  const permanent = id.startsWith('bc:');
  const { url, name } = await api<{ url: string; name: string }>(permanent ? `/api/broadcast/file/${id.slice(3)}` : `/api/shares/${id}/url`);
  const res = await fetch(url);
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  if (!permanent) await api(`/api/shares/${id}/done`, {});
}

/** Admin: upload a file to attach to a broadcast. Photos and videos are shrunk first. */
export async function uploadBroadcastFile(file: File, onProgress: ProgressFn) {
  if (file.size > 300 * 1024 * 1024) throw new Error('This file is too large.');
  const { blob, mime } = await prepare(file, onProgress);
  const s = await api<SignResponse>('/api/media/sign', { kind: 'broadcast', mime, size: blob.size });
  await uploadToStorage(s.uploadUrl, blob, mime, p => onProgress('uploading', p));
  return { key: s.key, name: file.name };
}

/**
 * Takes a few small still pictures from a video, spread across its length, as base64 JPEG.
 * The server checks these for adult content (the free checking plan cannot look at whole videos).
 */
async function videoFrames(blob: Blob, count = 6): Promise<string[]> {
  const url = URL.createObjectURL(blob);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error('video'));
      setTimeout(() => reject(new Error('timeout')), 15000);
    });
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
    const w = 320;
    const h = Math.max(1, Math.round((w * (v.videoHeight || 240)) / (v.videoWidth || 320)));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return [];
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      const t = Math.min(dur - 0.05, (dur * (i + 0.5)) / count);
      await new Promise<void>(resolve => {
        v.onseeked = () => resolve();
        setTimeout(resolve, 4000);
        v.currentTime = Math.max(0, t);
      });
      g.drawImage(v, 0, 0, w, h);
      const jpg = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.65));
      if (!jpg) continue;
      const bytes = new Uint8Array(await jpg.arrayBuffer());
      let bin = '';
      for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
      out.push(btoa(bin));
    }
    return out;
  } catch {
    return [];
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Validate, compress, upload and publish a story/status or reel. */
export async function publishPost(kind: 'story' | 'reel' | 'album', file: File, caption: string, cfg: MediaConfig, onProgress: ProgressFn, visibility?: 'public' | 'friends') {
  const isImage = file.type.startsWith('image/');
  const isAudio = file.type.startsWith('audio/');
  const isVideo = file.type.startsWith('video/');
  if (!isImage && !isAudio && !isVideo) throw new Error('Choose a photo, video or audio file');
  if (kind === 'reel' && !isVideo) throw new Error('Reels must be a video');
  if (kind === 'album' && isAudio) throw new Error('Album items can be a photo or a video');
  if (file.size > cfg.limits.share.mediaOriginalBytes) throw new Error(`This file is too large. The limit is ${mb(cfg.limits.share.mediaOriginalBytes)}.`);

  if (isVideo || isAudio) {
    const maxSec = kind === 'story' ? cfg.limits.story.maxMediaSec : cfg.limits.reel.maxVideoSec;
    const dur = await mediaDuration(file);
    if (dur > maxSec + 0.5) throw new Error(`Too long. ${kind === 'story' ? 'Statuses' : kind === 'album' ? 'Album videos' : 'Reels'} can be up to ${maxSec} seconds.`);
  }

  const { blob, mime } = await prepare(file, onProgress);
  const s = await api<SignResponse>('/api/media/sign', { kind, mime, size: blob.size });
  await uploadToStorage(s.uploadUrl, blob, mime, p => onProgress('uploading', p));
  await api('/api/posts', { key: s.key, caption, visibility, ...(mime.startsWith('video/') ? { frames: await videoFrames(blob) } : {}) });
}

/** Publish a photo or video to the Kite Network. The server checks it for adult content before it appears. */
export async function publishNetwork(file: File, caption: string, visibility: 'public' | 'friends', onProgress: ProgressFn) {
  const isVideo = file.type.startsWith('video/');
  if (!file.type.startsWith('image/') && !isVideo) throw new Error('Choose a photo or a video');
  if (file.size > 100 * 1024 * 1024) throw new Error('This file is too large (limit 100 MB).');
  if (isVideo) {
    const dur = await mediaDuration(file);
    if (dur > 30.5) throw new Error('Videos can be up to 30 seconds.');
  }
  const { blob, mime } = await prepare(file, onProgress);
  const s = await api<SignResponse>('/api/media/sign', { kind: 'network', mime, size: blob.size });
  await uploadToStorage(s.uploadUrl, blob, mime, p => onProgress('uploading', p));
  await api('/api/network/posts', { key: s.key, caption, visibility, ...(mime.startsWith('video/') ? { frames: await videoFrames(blob) } : {}) });
}

export async function loadFeed() {
  return api<{ posts: FeedPost[]; usedBytes: number; quotaBytes: number }>('/api/feed');
}

export function deletePost(id: string) {
  return api(`/api/posts/${id}`, undefined, 'DELETE');
}
