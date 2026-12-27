import { useEffect, useRef, useState } from 'react';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Crypto from 'expo-crypto';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import type { ChappClient, ChappSocket } from '../../../packages/api-client/src';
import type { Gif, Message, SendMessage, Sticker, UploadRequest } from '../../../packages/types/src';
import { colors, EMOJIS } from '../../../packages/ui-tokens/src';
import { Btn, Field, s } from './ui';

interface Props {
  client: ChappClient; socket: ChappSocket; conversationId: string;
  reply: Message | null; editing: Message | null; clear(): void; report(e: unknown): void;
}

export function Composer({ client, socket, conversationId, reply, editing, clear, report }: Props) {
  const [text, setText] = useState('');
  const [panel, setPanel] = useState<'emoji' | 'sticker' | 'gif' | null>(null);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const [gifs, setGifs] = useState<Gif[]>([]);
  const [query, setQuery] = useState('');
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const rec = useAudioRecorderState(recorder, 100);
  const levels = useRef<number[]>([]);
  const lastTyping = useRef(0);

  useEffect(() => { setText(editing?.body ?? ''); }, [editing]);
  useEffect(() => {
    if (rec.isRecording) levels.current.push(Math.max(0, Math.min(1, ((rec.metering ?? -60) + 60) / 60)));
  }, [rec.durationMillis]);

  const send = async (m: Omit<SendMessage, 'clientId'>) => {
    await client.send(conversationId, { ...m, clientId: Crypto.randomUUID(), replyToId: reply?.id });
    clear();
  };
  const work = (fn: () => Promise<unknown>) => void fn().catch(report);
  const upload = async (uri: string, meta: Omit<UploadRequest, 'size' | 'purpose'>) => {
    const blob = await (await fetch(uri)).blob();
    return client.upload({ ...meta, purpose: 'message', size: blob.size }, blob);
  };

  const submit = () => work(async () => {
    const body = text.trim();
    if (!body) return;
    if (editing) { await client.editMessage(editing.id, body); clear(); }
    else await send({ type: 'text', body });
    setText('');
  });
  const media = () => work(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1 });
    if (r.canceled) return;
    const a = r.assets[0];
    if (a.type === 'video') {
      const id = await upload(a.uri, { mime: a.mimeType ?? 'video/mp4' });
      return send({ type: 'video', attachmentIds: [id] });
    }
    const resize = Math.max(a.width, a.height) > 1600 ? [{ resize: a.width > a.height ? { width: 1600 } : { height: 1600 } }] : [];
    const img = await ImageManipulator.manipulateAsync(a.uri, resize, { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG });
    const id = await upload(img.uri, { mime: 'image/jpeg', width: img.width, height: img.height });
    return send({ type: 'image', attachmentIds: [id] });
  });
  const voice = () => work(async () => {
    if (!rec.isRecording) {
      if (!(await AudioModule.requestRecordingPermissionsAsync()).granted) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      levels.current = [];
      await recorder.prepareToRecordAsync();
      recorder.record();
      return;
    }
    const durationMs = Math.round(rec.durationMillis);
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    const all = levels.current;
    const bars = Math.min(40, all.length);
    const waveform = Array.from({ length: bars }, (_, i) => all[Math.floor((i * all.length) / bars)]);
    const id = await upload(recorder.uri!, { mime: 'audio/mp4', durationMs, waveform });
    await send({ type: 'voice', attachmentIds: [id] });
  });
  const toggle = (p: 'emoji' | 'sticker' | 'gif') => {
    setPanel(panel === p ? null : p);
    if (p === 'sticker') work(() => client.stickers().then(setStickers));
    if (p === 'gif') work(() => client.gifs('').then(setGifs));
  };

  return (
    <View style={[s.panel, { gap: 6 }]}>
      {(reply || editing) && (
        <Pressable onPress={() => { clear(); setText(''); }}>
          <Text style={s.muted} numberOfLines={1}>{editing ? 'Düzenleniyor' : `Yanıt: ${reply!.body ?? 'medya'}`} ✕</Text>
        </Pressable>
      )}
      {panel === 'emoji' && (
        <ScrollView style={{ maxHeight: 140 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {EMOJIS.map((e) => <Pressable key={e} onPress={() => setText((t) => t + e)}><Text style={{ fontSize: 26, padding: 4 }}>{e}</Text></Pressable>)}
        </ScrollView>
      )}
      {panel === 'sticker' && (
        <ScrollView horizontal>
          {stickers.map((st) => <Pressable key={st.id} onPress={() => { setPanel(null); work(() => send({ type: 'sticker', stickerId: st.id })); }}>
            <SvgUri uri={st.url} width={64} height={64} /></Pressable>)}
        </ScrollView>
      )}
      {panel === 'gif' && (
        <>
          <Field placeholder="GIF ara (GIPHY)" value={query} onChangeText={setQuery} onSubmitEditing={() => work(() => client.gifs(query).then(setGifs))} />
          <ScrollView horizontal>
            {gifs.map((g) => <Pressable key={g.id} onPress={() => { setPanel(null); work(() => send({ type: 'gif', gifUrl: g.url })); }}>
              <Image source={{ uri: g.previewUrl }} style={{ width: 100, height: 80, marginRight: 4 }} /></Pressable>)}
          </ScrollView>
        </>
      )}
      <View style={s.row}>
        <Btn label="😊" onPress={() => toggle('emoji')} />
        <Btn label="⭐" onPress={() => toggle('sticker')} />
        <Btn label="GIF" onPress={() => toggle('gif')} />
        <Btn label="📎" onPress={media} />
        <Btn label={rec.isRecording ? '⏹' : '🎤'} color={rec.isRecording ? colors.danger : colors.raised} onPress={voice} />
      </View>
      <View style={s.row}>
        <Field style={{ flex: 1 }} placeholder="Mesaj yaz" multiline value={text} onChangeText={(v) => {
          setText(v);
          if (Date.now() - lastTyping.current > 2000) { lastTyping.current = Date.now(); socket.emit('typing', { conversationId }); }
        }} />
        <Btn label="Gönder" color={colors.accent} onPress={submit} />
      </View>
    </View>
  );
}
