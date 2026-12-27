import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { colors } from '../../../packages/ui-tokens/src';
import { serverUrl, setServerUrl } from './client';
import { Btn, Field, s } from './ui';
import type { AuthState } from './useAuth';

export function AuthScreen({ auth }: { auth: AuthState }) {
  const [signup, setSignup] = useState(false);
  const [f, setF] = useState({ email: '', password: '', username: '', displayName: '' });
  const [server, setServer] = useState('');
  useEffect(() => { void serverUrl().then(setServer); }, []);
  const set = (k: keyof typeof f) => (v: string) => setF((old) => ({ ...old, [k]: v }));

  return (
    <ScrollView contentContainerStyle={[s.pad, { paddingTop: 48 }]} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>Chapp</Text>
      {auth.onboarding ? (
        <>
          <Text style={s.text}>Kullanıcı adını seç.</Text>
          <Field placeholder={`@${auth.onboarding.suggested}`} value={f.username} onChangeText={set('username')} />
          <Btn label="Devam et" color={colors.accent} onPress={() => void auth.chooseUsername(f.username || auth.onboarding!.suggested)} />
        </>
      ) : (
        <>
          {signup && <Field placeholder="Adın" value={f.displayName} onChangeText={set('displayName')} />}
          {signup && <Field placeholder="Kullanıcı adı (@)" value={f.username} onChangeText={set('username')} />}
          <Field placeholder="E-posta" keyboardType="email-address" value={f.email} onChangeText={set('email')} />
          <Field placeholder="Şifre" secureTextEntry value={f.password} onChangeText={set('password')} />
          <Btn label={signup ? 'Kayıt ol' : 'Giriş yap'} color={colors.accent}
            onPress={() => void (signup ? auth.register(f) : auth.login(f.email, f.password))} />
          <Btn label="Google ile devam et" onPress={() => void auth.google()} />
          <Btn label={signup ? 'Hesabım var' : 'Hesap oluştur'} onPress={() => setSignup(!signup)} />
        </>
      )}
      {!!auth.error && <Text style={{ color: colors.danger }}>{auth.error}</Text>}
      <Text style={s.muted}>Sunucu adresi</Text>
      <Field value={server} onChangeText={setServer} onEndEditing={() => void setServerUrl(server).then(auth.reload)} />
    </ScrollView>
  );
}
