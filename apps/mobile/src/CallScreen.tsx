import { Text, View, StyleSheet } from 'react-native';
import { RTCView } from 'react-native-webrtc';
import type { CallEngine, CallState } from '../../../packages/api-client/src';
import { colors } from '../../../packages/ui-tokens/src';
import { Btn, s } from './ui';

export function CallScreen({ state, engine }: { state: CallState; engine: CallEngine }) {
  const { call, incoming, error } = state;
  if (!call) return error ? <Btn label={`${error} ✕`} onPress={engine.dismissError} /> : null;
  const ringing = call.status === 'ringing';
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, padding: 12, gap: 8 }]}>
      <Text style={s.title}>
        {incoming && ringing ? `${call.caller.displayName} arıyor` : ringing ? 'Çalıyor…' : state.connection === 'connected' ? 'Görüşme' : 'Bağlanıyor…'}
      </Text>
      {state.remote ? <RTCView streamURL={state.remote.toURL()} style={{ flex: 1 }} objectFit="contain" /> : <View style={{ flex: 1 }} />}
      {state.local && !state.cameraOff && <RTCView streamURL={state.local.toURL()} style={{ width: 110, height: 150 }} mirror zOrder={1} />}
      <View style={[s.row, { flexWrap: 'wrap', justifyContent: 'center' }]}>
        {incoming && ringing ? <Btn label="Aç" color={colors.ok} onPress={() => void engine.accept()} /> : (
          <>
            <Btn label={state.muted ? 'Mikrofonu aç' : 'Sustur'} onPress={engine.toggleMute} />
            <Btn label={state.cameraOff ? 'Kamerayı aç' : 'Kamerayı kapat'} onPress={() => void engine.toggleCamera()} />
          </>
        )}
        <Btn label={incoming && ringing ? 'Reddet' : 'Kapat'} color={colors.danger} onPress={engine.hangup} />
      </View>
    </View>
  );
}
