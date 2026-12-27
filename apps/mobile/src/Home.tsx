import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, PermissionsAndroid, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { createCallEngine, type CallEngine, type CallState, type ChappClient, type ChappSocket } from '../../../packages/api-client/src';
import type { Conversation, FriendRequest, Me, User } from '../../../packages/types/src';
import { colors } from '../../../packages/ui-tokens/src';
import { CallScreen } from './CallScreen';
import { ChatScreen } from './ChatScreen';
import { nativeRtc } from './rtc';
import { Btn, Field, s } from './ui';

export const chatName = (c: Conversation, me: string) =>
  c.type === 'group' ? c.title! : c.members.find((m) => m.id !== me)?.displayName ?? 'Sohbet';

export function Home({ client, me }: { client: ChappClient; me: Me }) {
  const [socket, setSocket] = useState<ChappSocket | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [friends, setFriends] = useState<User[]>([]);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [tab, setTab] = useState<'chats' | 'friends'>('chats');
  const [openId, setOpenId] = useState<string | null>(null);
  const [call, setCall] = useState<CallState | null>(null);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const engine = useRef<CallEngine | null>(null);

  const report = useCallback((e: unknown) => Alert.alert('Chapp', (e as Error).message), []);
  const reload = useCallback(() => {
    client.conversations().then(setConvs).catch(report);
    client.friends().then(setFriends).catch(report);
    client.friendRequests().then((r) => setIncoming(r.incoming)).catch(report);
  }, [client, report]);

  useEffect(() => {
    const sock = client.connect();
    setSocket(sock);
    engine.current ??= createCallEngine(client, sock, nativeRtc, setCall);
    const events = ['connect', 'conversation:changed', 'friends:changed', 'message:updated', 'receipt:updated'] as const;
    events.forEach((e) => sock.on(e as 'connect', reload));
    sock.on('message:new', (m) => {
      reload();
      if (m.senderId !== me.id) sock.emit('receipt', { conversationId: m.conversationId, seq: m.seq, kind: 'delivered' });
    });
    reload();
    client.registerDevice().catch(() => undefined);
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    }
  }, [client, me.id, reload]);

  const act = (p: Promise<unknown>) => void p.then(reload).catch(report);
  const current = convs.find((c) => c.id === openId);
  const overlay = call && engine.current ? <CallScreen state={call} engine={engine.current} /> : null;

  if (current && socket) {
    return (
      <View style={s.screen}>
        <ChatScreen client={client} socket={socket} conv={current} me={me} friends={friends} report={report} reload={reload}
          onBack={() => setOpenId(null)} onCall={(kind) => void engine.current?.start(current.id, kind)} />
        {overlay}
      </View>
    );
  }
  return (
    <View style={s.screen}>
      <View style={[s.panel, s.row]}>
        <View style={{ flex: 1 }}><Text style={s.title}>{me.displayName}</Text><Text style={s.muted}>@{me.username}</Text></View>
        <Btn label="Çıkış" onPress={() => void client.logout()} />
      </View>
      <View style={[s.row, s.pad]}>
        <Btn label="Sohbetler" color={tab === 'chats' ? colors.accent : colors.raised} onPress={() => setTab('chats')} />
        <Btn label={`Arkadaşlar${incoming.length ? ` (${incoming.length})` : ''}`} color={tab === 'friends' ? colors.accent : colors.raised} onPress={() => setTab('friends')} />
      </View>
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        {tab === 'chats' ? convs.map((c) => (
          <Pressable key={c.id} style={[s.panel, s.row]} onPress={() => setOpenId(c.id)}>
            <View style={{ flex: 1 }}>
              <Text style={s.text}>{chatName(c, me.id)}</Text>
              <Text style={s.muted} numberOfLines={1}>{c.lastMessage?.body ?? (c.lastMessage ? 'Medya' : 'Henüz mesaj yok')}</Text>
            </View>
            {c.unread > 0 && <Text style={s.text}>{c.unread}</Text>}
          </Pressable>
        )) : (
          <>
            <Field placeholder="@kullanici_adi" value={name} onChangeText={setName} />
            <Btn label="Davet et" color={colors.accent} onPress={() => act(client.invite(name).then(() => setName('')))} />
            {incoming.map((r) => (
              <View key={r.id} style={s.row}>
                <Text style={[s.text, { flex: 1 }]}>@{r.from.username}</Text>
                <Btn label="Kabul" color={colors.ok} onPress={() => act(client.respond(r.id, true))} />
                <Btn label="Red" onPress={() => act(client.respond(r.id, false))} />
              </View>
            ))}
            {friends.map((u) => (
              <View key={u.id} style={s.row}>
                <Btn label={picked.includes(u.id) ? '☑' : '☐'} onPress={() => setPicked(picked.includes(u.id) ? picked.filter((x) => x !== u.id) : [...picked, u.id])} />
                <Pressable style={{ flex: 1 }} onLongPress={() => Alert.alert(`@${u.username}`, undefined, [
                  { text: 'Arkadaşlıktan çıkar', onPress: () => act(client.unfriend(u.id)) },
                  { text: 'Engelle', style: 'destructive', onPress: () => act(client.block(u.id)) },
                  { text: 'Vazgeç', style: 'cancel' },
                ])}><Text style={s.text}>{u.displayName}</Text><Text style={s.muted}>@{u.username}</Text></Pressable>
                <Btn label="Yaz" onPress={() => void client.openDirect(u.id).then(({ id }) => { reload(); setOpenId(id); }).catch(report)} />
              </View>
            ))}
            {picked.length > 0 && (
              <>
                <Field placeholder="Grup adı" value={title} onChangeText={setTitle} />
                <Btn label="Grup kur" color={colors.accent} onPress={() => void client.createGroup(title, picked)
                  .then((g) => { setPicked([]); setTitle(''); reload(); setOpenId(g.id); }).catch(report)} />
              </>
            )}
          </>
        )}
      </ScrollView>
      {overlay}
    </View>
  );
}
