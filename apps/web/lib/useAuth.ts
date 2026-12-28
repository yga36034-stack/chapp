'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChappClient } from '../../../packages/api-client/src';
import type { AuthResult, Me } from '../../../packages/types/src';
import { createPkce, errorText, makeClient } from './client';
import { checkUpdate } from './update';

export function useAuth() {
  const [client, setClient] = useState<ChappClient | null>(null);
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [onboarding, setOnboarding] = useState<{ token: string; suggested: string } | null>(null);
  const used = useRef(new Set<string>());

  const apply = useCallback((r: AuthResult) => {
    if (r.status === 'ok') { setUser(r.user); setOnboarding(null); }
    else setOnboarding({ token: r.onboardingToken, suggested: r.suggested });
  }, []);

  const run = useCallback(async (fn: () => Promise<AuthResult>) => {
    setError('');
    try { apply(await fn()); } catch (e) { setError(errorText(e)); }
  }, [apply]);

  useEffect(() => {
    const c = makeClient(() => setUser(null));
    setClient(c);
    const finishGoogle = async (params: URLSearchParams) => {
      const code = params.get('code');
      const verifier = localStorage.getItem('chapp.pkce');
      if (params.get('error')) setError('Google girişi tamamlanamadı.');
      if (!code || !verifier || used.current.has(code)) return;
      used.current.add(code);
      localStorage.removeItem('chapp.pkce');
      await run(() => c.googleExchange(code, verifier));
    };
    const off = window.chappDesktop?.onDeepLink((url) => void finishGoogle(new URL(url).searchParams));
    (async () => {
      const params = new URLSearchParams(location.search);
      if (params.size) history.replaceState(null, '', location.pathname);
      void checkUpdate();
      await finishGoogle(params);
      // Sunucu hiç yanıt vermezse (kapalı ya da tarayıcı engelliyor) giriş ekranı yine açılsın.
      const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 5000));
      try { setUser(await Promise.race([c.me(), timeout])); } catch { /* oturum yok */ }
      setLoading(false);
    })();
    return off;
  }, [run]);

  return {
    client, user, loading, error, onboarding,
    login: (email: string, password: string) => run(() => client!.login({ email, password })),
    register: (p: { email: string; password: string; username: string; displayName: string }) => run(() => client!.register(p)),
    chooseUsername: (username: string) => run(() => client!.chooseUsername(onboarding!.token, username)),
    async google() {
      const { verifier, challenge } = await createPkce();
      localStorage.setItem('chapp.pkce', verifier);
      const url = client!.googleStartUrl(challenge);
      if (window.chappDesktop) await window.chappDesktop.openExternal(url);
      else location.assign(url);
    },
  };
}
export type AuthState = ReturnType<typeof useAuth>;
