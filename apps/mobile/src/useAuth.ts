import { useCallback, useEffect, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import type { ChappClient } from '../../../packages/api-client/src';
import type { AuthResult, Me } from '../../../packages/types/src';
import { createPkce, makeClient } from './client';

export function useAuth() {
  const [client, setClient] = useState<ChappClient | null>(null);
  const [user, setUser] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const [onboarding, setOnboarding] = useState<{ token: string; suggested: string } | null>(null);
  const [generation, setGeneration] = useState(0);

  const run = useCallback(async (fn: () => Promise<AuthResult>) => {
    setError('');
    try {
      const r = await fn();
      if (r.status === 'ok') { setUser(r.user); setOnboarding(null); }
      else setOnboarding({ token: r.onboardingToken, suggested: r.suggested });
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => {
    void (async () => {
      const c = await makeClient(() => setUser(null));
      // Sunucu yanıt vermezse giriş ekranı yine açılsın.
      const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 5000));
      try { setUser(await Promise.race([c.me(), timeout])); } catch { /* oturum yok */ }
      setClient(c);
    })();
  }, [generation]);

  return {
    client, user, error, onboarding,
    reload: () => { setClient(null); setGeneration((g) => g + 1); },
    login: (email: string, password: string) => run(() => client!.login({ email, password })),
    register: (p: { email: string; password: string; username: string; displayName: string }) => run(() => client!.register(p)),
    chooseUsername: (name: string) => run(() => client!.chooseUsername(onboarding!.token, name)),
    async google() {
      const { verifier, challenge } = await createPkce();
      const res = await WebBrowser.openAuthSessionAsync(client!.googleStartUrl(challenge), 'chapp://auth/callback');
      if (res.type !== 'success') return;
      const code = /[?&]code=([^&#]+)/.exec(res.url)?.[1];
      if (code) await run(() => client!.googleExchange(code, verifier));
      else setError('Google girişi tamamlanamadı.');
    },
  };
}
export type AuthState = ReturnType<typeof useAuth>;
