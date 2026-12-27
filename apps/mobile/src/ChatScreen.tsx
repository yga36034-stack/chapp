import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Image, Pressable, Text, View } from 'react-native';
import type { ChappClient, ChappSocket } from '../../../packages/api-client/src';
import type { CallKind, Conversation, Me, Message, User } from '../../../packages/types/src';
import { colors } from '../../../packages/ui-tokens/src';
import { Composer } from './Composer';
import { Content } from './Content';
import { chatName } from './Home';
import { Btn, s } from './ui';

interface Props {
  client: ChappClient; socket: ChappSocket; conv: Conversation; me: Me; friends: User[];
  onBack(): void; onCall(kind: CallKind): void; report(e: unknown): void; reload(): void;
}
const merge = (list: Message[], add: Message[]) =>
  [...new Map([...list, ...add].map((m) => [m.id, m])).values()].sort((a, b) => b.seq - a.seq);

export function ChatScreen({ client, socket, conv, me, friends, onBack, onCall, report, reload }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [typing, setTyping] = useState(false);
  const [settings, setSettings] = useState(false);
  const exhausted = useRef(false);

  const load = useCallback((before?: number) => {
    client.messages(conv.id, before).then((m) => {
      if (before && m.length < 50) exhausted.current = true;
      setMessages((old) => merge(old, m));
    }).catch(report);
  }, [client, conv.id, report]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const add = (m: Message) => { if (m.conversationId === conv.id) setMessages((old) => merge(old, [m])); };
    const onTyping = (t: { conversationId: string }) => {
      if (t.conversationId !== conv.id) return;
      setTyping(true); clearTimeout(timer); timer = setTimeout(() => setTyping(false), 2500);
    };
    const onConnect = () => load();
    socket.on('message:new', add); socket.on('message:updated', add); socket.on('typing', onTyping); socket.on('connect', onConnect);
    load();
    return () => {
      socket.off('message:new', add); socket.off('message:updated', add); socket.off('typing', onTyping); socket.off('connect', onConnect);
      clearTimeout(timer);
    };
  }, [socket, conv.id, load]);

  const lastSeq = messages[0]?.seq;
  useEffect(() => {
    if (lastSeq) socket.emit('receipt', { conversationId: conv.id, seq: lastSeq, kind: 'read' });
  }, [lastSeq, socket, conv.id]);

  const others = conv.members.filter((m) => m.id !== me.id);
  const tick = (m: Message) =>
    others.every((o) => o.lastReadSeq >= m.seq) ? 'okundu' : others.every((o) => o.lastDeliveredSeq >= m.seq) ? 'iletildi' : 'gönderildi';
  const admin = conv.members.find((m) => m.id === me.id)?.role === 'admin';
  const act = (p: Promise<unknown>) => void p.then(reload).catch(report);

  const actions = (m: Message) => Alert.alert('Mesaj', undefined, [
    { text: 'Yanıtla', onPress: () => { setReply(m); setEditing(null); } },
    ...(m.senderId === me.id ? [
      ...(m.type === 'text' ? [{ text: 'Düzenle', onPress: () => { setEditing(m); setReply(null); } }] : []),
      { text: 'Sil', onPress: () => void client.deleteMessage(m.id).catch(report) },
    ] : []),
  ], { cancelable: true });

  return (
    <View style={s.screen}>
      <View style={[s.panel, s.row]}>
        <Btn label="←" onPress={onBack} />
        <View style={{ flex: 1 }}><Text style={s.title}>{chatName(conv, me.id)}</Text>
          <Text style={s.muted}>{typing ? 'yazıyor…' : conv.type === 'group' ? `${conv.members.length} üye` : `@${others[0]?.username}`}</Text></View>
        {conv.type === 'direct' ? (<><Btn label="📞" onPress={() => onCall('audio')} /><Btn label="🎥" onPress={() => onCall('video')} /></>)
          : <Btn label="Üyeler" onPress={() => setSettings(!settings)} />}
      </View>
      {settings && (
        <View style={[s.panel, { gap: 6 }]}>
          {conv.members.map((m) => (
            <View key={m.id} style={s.row}>
              <Text style={[s.text, { flex: 1 }]}>{m.displayName}{m.role === 'admin' ? ' (yönetici)' : ''}</Text>
              {admin && m.id !== me.id && <Btn label="Çıkar" onPress={() => act(client.removeMember(conv.id, m.id))} />}
            </View>
          ))}
          {admin && friends.filter((f) => !conv.members.some((m) => m.id === f.id)).map((f) => (
            <Btn key={f.id} label={`+ ${f.displayName}`} onPress={() => act(client.addMembers(conv.id, [f.id]))} />
          ))}
          <Btn label="Gruptan ayrıl" color={colors.danger} onPress={() => void client.removeMember(conv.id, me.id).then(() => { onBack(); reload(); }).catch(report)} />
        </View>
      )}
      <FlatList inverted data={messages} keyExtractor={(m) => m.id} contentContainerStyle={s.pad}
        onEndReached={() => { if (!exhausted.current && messages.length >= 50) load(messages.at(-1)!.seq); }}
        renderItem={({ item: m }) => {
          const mine = m.senderId === me.id;
          const sender = conv.members.find((u) => u.id === m.senderId);
          return (
            <Pressable onLongPress={() => !m.deletedAt && actions(m)} style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
              <View style={[s.bubble, { backgroundColor: mine ? colors.accentSoft : colors.raised }]}>
                {conv.type === 'group' && !mine && (
                  <View style={s.row}>{sender?.avatarUrl && <Image source={{ uri: sender.avatarUrl }} style={{ width: 20, height: 20, borderRadius: 10 }} />}
                    <Text style={{ color: colors.accent, fontSize: 12 }}>{sender?.displayName}</Text></View>
                )}
                {m.replyToId && <Text style={s.muted}>↩ {messages.find((x) => x.id === m.replyToId)?.body ?? 'mesaj'}</Text>}
                {m.deletedAt ? <Text style={s.muted}>Bu mesaj silindi</Text> : <Content m={m} />}
              </View>
              <Text style={s.muted}>
                {new Date(m.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                {m.editedAt ? ' · düzenlendi' : ''}{mine ? ` · ${tick(m)}` : ''}
              </Text>
            </Pressable>
          );
        }} />
      <Composer client={client} socket={socket} conversationId={conv.id} reply={reply} editing={editing}
        clear={() => { setReply(null); setEditing(null); }} report={report} />
    </View>
  );
}
