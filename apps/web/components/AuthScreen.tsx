'use client';
import { useState, type FormEvent } from 'react';
import { serverUrl } from '../lib/client';
import type { AuthState } from '../lib/useAuth';

export function AuthScreen({ auth }: { auth: AuthState }) {
  const [signup, setSignup] = useState(false);
  const [f, setF] = useState({ email: '', password: '', username: '', displayName: '' });
  const field = (k: keyof typeof f, label: string, type = 'text') => (
    <input className="input" type={type} placeholder={label} aria-label={label} required value={f[k]}
      onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (auth.onboarding) void auth.chooseUsername(f.username || auth.onboarding.suggested);
    else if (signup) void auth.register(f);
    else void auth.login(f.email, f.password);
  };
  return (
    <main className="min-h-full grid place-items-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-2xl bg-panel p-6">
        <h1 className="text-2xl font-bold">Chapp</h1>
        {auth.onboarding ? (
          <>
            <p className="text-muted">Kullanıcı adını seç. Arkadaşların seni bununla ekleyecek.</p>
            <input className="input" aria-label="Kullanıcı adı" placeholder={`@${auth.onboarding.suggested}`} value={f.username}
              onChange={(e) => setF({ ...f, username: e.target.value })} />
            <button className="btn w-full">Devam et</button>
          </>
        ) : (
          <>
            {signup && field('displayName', 'Adın')}
            {signup && field('username', 'Kullanıcı adı (@)')}
            {field('email', 'E-posta', 'email')}
            {field('password', 'Şifre', 'password')}
            <button className="btn w-full">{signup ? 'Kayıt ol' : 'Giriş yap'}</button>
            <button type="button" className="btn2 w-full" onClick={() => void auth.google()}>Google ile devam et</button>
            <button type="button" className="text-sm text-muted underline" onClick={() => setSignup(!signup)}>
              {signup ? 'Hesabım var' : 'Hesap oluştur'}
            </button>
          </>
        )}
        {auth.error && <p role="alert" className="text-sm text-danger">{auth.error}</p>}
        <button type="button" className="block text-xs text-muted" onClick={() => {
          const next = prompt('Sunucu adresi', serverUrl());
          if (next !== null) { localStorage.setItem('chapp.server', next.trim()); location.reload(); }
        }}>Sunucu: {serverUrl()}</button>
      </form>
    </main>
  );
}
