import { useState } from 'react';
import { StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../../packages/ui-tokens/src';
import { AuthScreen } from './AuthScreen';
import { Home } from './Home';
import { s } from './ui';
import { useAuth } from './useAuth';

export default function App() {
  const auth = useAuth();
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar barStyle="light-content" backgroundColor={colors.bg} />
        {!auth.client ? <View style={s.pad}><Text style={s.muted}>Yükleniyor…</Text></View>
          : auth.user ? <Home key={auth.user.id} client={auth.client} me={auth.user} />
            : <AuthScreen auth={auth} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
