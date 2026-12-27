export type ID = string;
export type Platform = 'web' | 'android' | 'desktop';

export interface User { id: ID; username: string; displayName: string; avatarUrl: string | null }
export interface Me extends User { email: string }
export interface Tokens { accessToken: string; refreshToken: string }
export type AuthResult =
  | (Tokens & { status: 'ok'; user: Me })
  | { status: 'needs_username'; onboardingToken: string; suggested: string };

export interface FriendRequest { id: ID; from: User; to: User; createdAt: string }

export type Role = 'admin' | 'member';
export interface Member extends User { role: Role; lastReadSeq: number; lastDeliveredSeq: number }
export interface Conversation {
  id: ID;
  type: 'direct' | 'group';
  title: string | null;
  photoUrl: string | null;
  members: Member[];
  lastMessage: Message | null;
  unread: number;
}

export type MessageType = 'text' | 'voice' | 'image' | 'video' | 'gif' | 'sticker';
export interface Attachment {
  id: ID;
  url: string;
  mime: string;
  size: number;
  durationMs: number | null;
  waveform: number[] | null;
  width: number | null;
  height: number | null;
}
export interface Message {
  id: ID;
  seq: number;
  conversationId: ID;
  senderId: ID;
  clientId: string;
  type: MessageType;
  body: string | null;
  replyToId: ID | null;
  attachments: Attachment[];
  stickerUrl: string | null;
  gifUrl: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}
export interface SendMessage {
  clientId: string;
  type: MessageType;
  body?: string;
  replyToId?: ID;
  attachmentIds?: ID[];
  stickerId?: ID;
  gifUrl?: string;
}
export interface Sticker { id: ID; pack: string; name: string; url: string }
export interface Gif { id: string; url: string; previewUrl: string }

export interface UploadRequest {
  purpose: 'message' | 'avatar';
  mime: string;
  size: number;
  durationMs?: number;
  waveform?: number[];
  width?: number;
  height?: number;
}
export interface UploadTicket { attachmentId: ID; uploadUrl: string; headers: Record<string, string> }

export type CallKind = 'audio' | 'video';
export type CallStatus = 'ringing' | 'accepted' | 'rejected' | 'missed' | 'ended';
export interface Call {
  id: ID;
  conversationId: ID;
  kind: CallKind;
  status: CallStatus;
  caller: User;
  calleeId: ID;
  createdAt: string;
}
export interface IceServer { urls: string | string[]; username?: string; credential?: string }
export type Signal =
  | { type: 'offer' | 'answer'; sdp: string }
  | { type: 'candidate'; candidate: unknown };

export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export interface ServerToClient {
  'message:new': (m: Message) => void;
  'message:updated': (m: Message) => void;
  'receipt:updated': (r: { conversationId: ID; userId: ID; lastReadSeq: number; lastDeliveredSeq: number }) => void;
  'typing': (t: { conversationId: ID; userId: ID }) => void;
  'conversation:changed': (c: { conversationId: ID }) => void;
  'friends:changed': () => void;
  'call:incoming': (c: Call) => void;
  'call:updated': (c: Call) => void;
  'call:taken': (c: { callId: ID }) => void;
  'rtc:signal': (s: { callId: ID; signal: Signal }) => void;
}
export interface ClientToServer {
  'message:send': (p: SendMessage & { conversationId: ID }, ack: (r: Ack<Message>) => void) => void;
  'receipt': (p: { conversationId: ID; seq: number; kind: 'delivered' | 'read' }) => void;
  'typing': (p: { conversationId: ID }) => void;
  'call:invite': (p: { conversationId: ID; kind: CallKind }, ack: (r: Ack<Call>) => void) => void;
  'call:accept': (p: { callId: ID }, ack: (r: Ack<Call>) => void) => void;
  'call:reject': (p: { callId: ID }) => void;
  'call:end': (p: { callId: ID }) => void;
  'rtc:signal': (p: { callId: ID; signal: Signal }) => void;
}
