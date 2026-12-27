'use client';
import { useEffect, useState } from 'react';
import { AuthScreen } from '../components/AuthScreen';
import { Home } from '../components/Home';
import { useAuth } from '../lib/useAuth';

function App() {
  const auth = useAuth();
  if (auth.loading) return <p className="p-8 text-muted">Yükleniyor…</p>;
  if (!auth.user) return <AuthScreen auth={auth} />;
  return <Home key={auth.user.id} client={auth.client!} me={auth.user} />;
}

export default function Page() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <App /> : null;
}
