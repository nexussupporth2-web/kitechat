export type CallType = 'audio' | 'video';
export type MsgStatus = 'sent' | 'received' | 'read';

export interface User {
  userId: string;
  name: string;
  avatar: string;
  /** Link to the profile picture, if the user has one. */
  photoUrl?: string | null;
  isAdmin?: boolean;
  mustChangePassword?: boolean;
  /** True when this person still has to add their email and mobile number. */
  needsContact?: boolean;
  /** How this person chose to show their messages to friends. */
  style?: { color?: string; font?: string; accent?: string };
}

export interface Friend extends User {
  isOnline: boolean;
  /** Position among the chats this person pinned (0 to 2), or -1 when not pinned. */
  pinOrder?: number;
  /** My own settings for this chat (long-press menu). */
  prefs?: { archived?: boolean; hiddenAt?: number; clearedAt?: number; silent?: boolean; muteCalls?: boolean };
}

export interface ChatMessage {
  id: string;
  senderId: string;
  recipientId: string;
  message: string;
  timestamp: number;
  status: MsgStatus;
  reactions: Record<string, string>;
  file?: { id: string; name: string; size: number; gone: boolean; permanent?: boolean; mime?: string; opened?: boolean };
  broadcast?: boolean;
  pinned?: boolean;
  replyTo?: { id: string; senderId: string; text: string };
  forwarded?: boolean;
  edited?: boolean;
  deleted?: boolean;
  hiddenFor?: string[];
}

export interface FeedPost {
  id: string;
  kind: 'story' | 'reel';
  mime: string;
  size: number;
  caption: string;
  createdAt: number;
  expiresAt: number | null;
  ownerId: string;
  ownerName: string;
  ownerAvatar: string;
  url: string;
}

export interface IncomingCall {
  roomId: string;
  callerId: string;
  callerName: string;
  type: CallType;
}
