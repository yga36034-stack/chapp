'use client';
import { useEffect, useState } from 'react';
import type { ChappClient } from '../../../packages/api-client/src';
import { errorText } from '../lib/client';

type Info = { email: string; username: string; emailVerified: boolean; hasPassword: boolean };

export function Account({ client, onClose }: { client: ChappClient; onClose(): void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [f, setF] = useState({ username: '', password: '', next: '', email: '', code: '', confirm: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => client.account<Info>('GET').then(setInfo).catch((e) => setMsg(errorText(e)));
  useEffect(() => { void load(); }, []);

  const run = (method: string, path: string, body: object, ok: string, after: () => unknown = load) => {
    setBusy(true); setMsg('Bekle…');
    return client.account(method, path, body).then(() => { setMsg(ok); return after(); })
      .catch((e) => setMsg(errorText(e))).finally(() => setBusy(false));
  };
  const input = (k: keyof typeof f, label: string, type = 'text') => (
    <input className="input" type={type} aria-label={label} placeholder={label} value={f[k]}
      onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  );
  const button = (label: string, onClick: () => void) => <button type="button" className="btn2 w-full" disabled={busy} onClick={onClick}>{label}</button>;

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-black/80 p-4">
      <div className="mx-auto max-w-sm space-y-2 rounded-xl p-4" style={{ background: '#1e1f2b', color: '#fff' }}>
        {button('Kapat', onClose)}
        {msg && <p role="alert" className="text-sm">{msg}</p>}
        {info && <>
          <p>@{info.username} · {info.email} ({info.emailVerified ? 'doğrulandı' : 'doğrulanmadı'})</p>
          {input('username', 'Yeni kullanıcı adı')}
          {button('Kullanıcı adını değiştir', () => void run('POST', '/username', f, 'Değişti.', () => location.reload()))}
          {info.hasPassword && input('password', 'Mevcut şifre', 'password')}
          {input('next', 'Yeni şifre (en az 8)', 'password')}
          {button('Şifreyi değiştir', () => void run('POST', '/password', f, 'Şifre değişti.', () => client.logout()))}
          {input('email', 'Yeni e-posta', 'email')}
          {button('E-postayı değiştir (kod gönder)', () => void run('POST', '/email', f, 'Kod yeni adrese gönderildi, 1 dakika geçerli.'))}
          {!info.emailVerified && button('E-postamı doğrula (kod gönder)', () => void run('POST', '/verify/send', {}, 'Kod gönderildi, 1 dakika geçerli.'))}
          {input('code', 'E-postadaki kod')}
          {button('Kodu onayla', () => void run('POST', '/verify', f, 'Onaylandı.'))}
          <hr />
          {input('confirm', 'Silmek için kullanıcı adını yaz')}
          {button('Hesabımı kalıcı olarak sil', () => void run('DELETE', '', { password: f.password, username: f.confirm }, 'Silindi.', () => client.logout()))}
        </>}
      </div>
    </div>
  );
}
