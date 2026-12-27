import { io, type Socket } from 'socket.io-client';
import type {
  AuthResult, ClientToServer, Conversation, FriendRequest, Gif, IceServer, Me, Message,
  Platform, SendMessage, ServerToClient, Sticker, Tokens, UploadRequest, UploadTicket, User,
} from '../../types/src';

export * from './call';

export type ChappSocket = Socket<ServerToClient, ClientToServer>;

/** Her platform kendi güvenli deposunu verir (localStorage / safeStorage / SecureStore). */
export interface TokenStore {
  get(): Promise<Tokens | null>;
  set(t: Tokens | null): Promise<void>;
  /** Birden çok sekmede refresh yarışını önler (web). */
  lock?<T>(fn: () => Promise<T>): Promise<T>;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export function createClient(baseUrl: string, store: TokenStore, platform: Platform, onSignedOut: () => void) {
  const base = baseUrl.replace(/\/+$/, '');
  let refreshing: Promise<string | null> | null = null;
  let socket: ChappSocket | null = null;

  async function doRefresh(stale: string): Promise<string | null> {
    const run = async () => {
      const current = await store.get();
      if (!current) return null;
      if (current.accessToken !== stale) return current.accessToken; // başka sekme yeniledi
      const res = await fetch(`${base}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      if (res.status === 401) {
        await store.set(null);
        onSignedOut();
        return null;
      }
      if (!res.ok) throw new ApiError(res.status, 'refresh_failed');
      const t = (await res.json()) as Tokens;
      await store.set(t);
      return t.accessToken;
    };
    return store.lock ? store.lock(run) : run();
  }
  const refresh = (stale: string) =>
    (refreshing ??= doRefresh(stale).finally(() => { refreshing = null; }));

  async function req<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
    const tokens = await store.get();
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(tokens ? { authorization: `Bearer ${tokens.accessToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401 && tokens && !retried && !path.startsWith('/auth/')) {
      if (await refresh(tokens.accessToken)) return req<T>(method, path, body, true);
    }
    const data = res.status === 204 ? undefined : await res.json().catch(() => undefined);
    if (!res.ok) throw new ApiError(res.status, (data as { error?: string })?.error ?? 'request_failed');
    return data as T;
  }

  async function keep(r: AuthResult) {
    if (r.status === 'ok') await store.set({ accessToken: r.accessToken, refreshToken: r.refreshToken });
    return r;
  }

  return {
    base,
    platform,
    register: (p: { email: string; password: string; username: string; displayName: string }) =>
      req<AuthResult>('POST', '/auth/register', p).then(keep),
    login: (p: { email: string; password: string }) => req<AuthResult>('POST', '/auth/login', p).then(keep),
    googleStartUrl: (codeChallenge: string) =>
      `${base}/auth/google/start?platform=${platform}&code_challenge=${encodeURIComponent(codeChallenge)}`,
    googleExchange: (code: string, codeVerifier: string) =>
      req<AuthResult>('POST', '/auth/exchange', { code, codeVerifier }).then(keep),
    chooseUsername: (onboardingToken: string, username: string) =>
      req<AuthResult>('POST', '/auth/username', { onboardingToken, username }).then(keep),
    account: <T = unknown>(method: string, path = '', body?: unknown) => req<T>(method, `/account${path}`, body),
    async logout() {
      const t = await store.get();
      socket?.disconnect();
      socket = null;
      await store.set(null);
      if (t) await req('POST', '/auth/logout', { refreshToken: t.refreshToken }).catch(() => undefined);
      onSignedOut();
    },

    me: () => req<Me>('GET', '/me'),
    updateMe: (p: { displayName?: string; avatarAttachmentId?: string }) => req<Me>('PATCH', '/me', p),

    friends: () => req<User[]>('GET', '/friends'),
    friendRequests: () => req<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>('GET', '/friends/requests'),
    invite: (username: string) => req<{ status: 'pending' | 'accepted' }>('POST', '/friends/requests', { username }),
    respond: (id: string, accept: boolean) => req<void>('POST', `/friends/requests/${id}`, { accept }),
    unfriend: (userId: string) => req<void>('DELETE', `/friends/${userId}`),
    block: (userId: string) => req<void>('POST', `/blocks/${userId}`),
    unblock: (userId: string) => req<void>('DELETE', `/blocks/${userId}`),
    blocks: () => req<User[]>('GET', '/blocks'),

    conversations: () => req<Conversation[]>('GET', '/conversations'),
    openDirect: (userId: string) => req<{ id: string }>('POST', '/conversations/direct', { userId }),
    createGroup: (title: string, memberIds: string[]) =>
      req<{ id: string }>('POST', '/conversations/group', { title, memberIds }),
    updateGroup: (id: string, p: { title?: string; photoAttachmentId?: string }) =>
      req<void>('PATCH', `/conversations/${id}`, p),
    addMembers: (id: string, memberIds: string[]) => req<void>('POST', `/conversations/${id}/members`, { memberIds }),
    removeMember: (id: string, userId: string) => req<void>('DELETE', `/conversations/${id}/members/${userId}`),
    setRole: (id: string, userId: string, role: 'admin' | 'member') =>
      req<void>('PATCH', `/conversations/${id}/members/${userId}`, { role }),

    messages: (conversationId: string, before?: number) =>
      req<Message[]>('GET', `/conversations/${conversationId}/messages${before ? `?before=${before}` : ''}`),
    send: (conversationId: string, m: SendMessage) =>
      req<Message>('POST', `/conversations/${conversationId}/messages`, m),
    editMessage: (id: string, body: string) => req<Message>('PATCH', `/messages/${id}`, { body }),
    deleteMessage: (id: string) => req<Message>('DELETE', `/messages/${id}`),

    createUpload: (p: UploadRequest) => req<UploadTicket>('POST', '/uploads', p),
    completeUpload: (id: string) => req<{ id: string }>('POST', `/uploads/${id}/complete`),
    async upload(meta: UploadRequest, data: Blob): Promise<string> {
      const t = await this.createUpload(meta);
      const res = await fetch(t.uploadUrl, { method: 'PUT', headers: t.headers, body: data });
      if (!res.ok) throw new ApiError(res.status, 'upload_failed');
      await this.completeUpload(t.attachmentId);
      return t.attachmentId;
    },

    stickers: () => req<Sticker[]>('GET', '/stickers'),
    gifs: (q: string) => req<Gif[]>('GET', `/gifs?q=${encodeURIComponent(q)}`),
    iceServers: () => req<IceServer[]>('GET', '/calls/ice'),
    registerDevice: (pushToken?: string) => req<void>('POST', '/devices', { platform, pushToken }),

    connect(): ChappSocket {
      if (socket) return socket;
      const s: ChappSocket = io(base, {
        transports: ['websocket'],
        auth: (cb) => { store.get().then((t) => cb({ token: t?.accessToken })); },
      });
      s.on('connect_error', async (err) => {
        if (err.message !== 'unauthorized') return; // ağ hatasında socket.io kendi dener
        const t = await store.get();
        if (t && (await refresh(t.accessToken).catch(() => null))) s.connect();
      });
      socket = s;
      return s;
    },
  };
}
export type ChappClient = ReturnType<typeof createClient>;
