'use client';
import { createClient, type TokenStore } from '../../../packages/api-client/src';
import type { Tokens } from '../../../packages/types/src';

export interface DesktopBridge {
  getTokens(): Promise<Tokens | null>;
  setTokens(t: Tokens | null): Promise<void>;
  openExternal(url: string): Promise<void>;
  onDeepLink(cb: (url: string) => void): () => void;
}
declare global { interface Window { chappDesktop?: DesktopBridge } }

const KEY = 'chapp.tokens';
const store: TokenStore = {
  async get() {
    if (window.chappDesktop) return window.chappDesktop.getTokens();
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  },
  async set(t) {
    if (window.chappDesktop) return window.chappDesktop.setTokens(t);
    if (t) localStorage.setItem(KEY, JSON.stringify(t));
    else localStorage.removeItem(KEY);
  },
  lock: (fn) => (navigator.locks ? (navigator.locks.request('chapp-refresh', fn) as ReturnType<typeof fn>) : fn()),
};

export const serverUrl = () => 'https://chapp.taildc4583.ts.net';

export const makeClient = (onSignedOut: () => void) =>
  createClient(serverUrl(), store, window.chappDesktop ? 'desktop' : 'web', onSignedOut);

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function createPkce() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}

const ERRORS: Record<string, string> = {
  wrong_password: 'Mevcut şifre hatalı.',
  invalid_code: 'Kod hatalı ya da süresi dolmuş.',
  mail_not_configured: 'E-posta gönderimi sunucuda ayarlanmamış.',
  mail_failed: 'E-posta gönderilemedi.',
  invalid_credentials: 'E-posta veya şifre hatalı.',
  email_or_username_taken: 'Bu e-posta veya kullanıcı adı alınmış.',
  username_taken: 'Bu kullanıcı adı alınmış.',
  invalid_input: 'Bilgileri kontrol et. Kullanıcı adı 3-20 karakter (a-z, 0-9, _), şifre en az 8 karakter.',
  user_not_found: 'Kullanıcı bulunamadı.',
  already_friends: 'Zaten arkadaşsınız.',
  not_friends: 'Bunun için arkadaş olmalısınız.',
  busy: 'Kullanıcı meşgul.',
  rate_limited: 'Çok fazla deneme. Biraz bekle.',
  google_not_configured: 'Google girişi sunucuda ayarlanmamış.',
  gifs_not_configured: 'GIF anahtarı sunucuda ayarlanmamış.',
  file_too_large: 'Dosya çok büyük.',
  unsupported_type: 'Bu dosya türü desteklenmiyor.',
  rejected: 'Arama reddedildi.',
  missed: 'Yanıt yok.',
  ended: 'Arama bitti.',
  connection_failed: 'Bağlantı kurulamadı.',
};
export const errorText = (e: unknown) => {
  const code = typeof e === 'string' ? e : (e as { code?: string; message?: string }).code ?? (e as Error).message;
  return ERRORS[code] ?? `Bir sorun oluştu (${code}).`;
};
