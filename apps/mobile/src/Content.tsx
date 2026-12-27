import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Image, Text, View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import type { Attachment, Message } from '../../../packages/types/src';
import { colors } from '../../../packages/ui-tokens/src';
import { Btn, s } from './ui';

function Voice({ a }: { a: Attachment }) {
  const player = useAudioPlayer(a.url);
  const status = useAudioPlayerStatus(player);
  const toggle = () => {
    if (status.playing) return player.pause();
    if (status.didJustFinish) void player.seekTo(0);
    player.play();
  };
  return (
    <View style={s.row}>
      <Btn label={status.playing ? '⏸' : '▶'} onPress={toggle} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 28, gap: 1 }}>
        {a.waveform?.map((v, i) => <View key={i} style={{ width: 3, height: Math.max(3, v * 28), backgroundColor: colors.accent }} />)}
      </View>
      <Text style={s.muted}>{Math.round((a.durationMs ?? 0) / 1000)} sn</Text>
    </View>
  );
}
function Video({ url }: { url: string }) {
  const player = useVideoPlayer(url);
  return <VideoView player={player} style={{ width: 240, height: 180 }} nativeControls />;
}

export function Content({ m }: { m: Message }) {
  const a = m.attachments[0];
  if (m.type === 'voice' && a) return <Voice a={a} />;
  if (m.type === 'video' && a) return <Video url={a.url} />;
  if (m.type === 'image' && a) return <Image source={{ uri: a.url }} style={{ width: 240, height: 240 }} resizeMode="contain" />;
  if (m.type === 'sticker') return <SvgUri uri={m.stickerUrl} width={110} height={110} />;
  if (m.type === 'gif') return <Image source={{ uri: m.gifUrl! }} style={{ width: 220, height: 180 }} resizeMode="contain" />;
  return <Text style={s.text}>{m.body}</Text>;
}
