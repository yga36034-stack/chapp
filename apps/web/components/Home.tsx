'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createCallEngine, type CallEngine, type CallState, type ChappClient, type ChappSocket } from '../../../packages/api-client/src';
import type { Conversation, FriendRequest, Me, User } from '../../../packages/types/src';
import { errorText } from '../lib/client';
import { browserRtc } from '../lib/rtc';
import { Account } from './Account';
import { CallOverlay } from './CallOverlay';
import { ChatView } from './ChatView';
import { Friends } from './Friends';

export const chatName = (c: Conversation, me: string) =>
  c.type === 'group' ? c.title! : c.members.find((m) => m.id !== me)?.displayName ?? 'Sohbet';

export function Home({ client, me }: { client: ChappClient; me: Me }) {
  const [socket, setSocket] = useState<ChappSocket | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [friends, setFriends] = useState<User[]>([]);
  const [requests, setRequests] = useState<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>({ incoming: [], outgoing: [] });
  const [tab, setTab] = useState<'chats' | 'friends'>('chats');
  const [openId, setOpenId] = useState<string | null>(null);
  const [call, setCall] = useState<CallState | null>(null);
  const [notice, setNotice] = useState('');
  const [settings, setSettings] = useState(false);
  const engine = useRef<CallEngine | null>(null);

  const report = useCallback((e: unknown) => setNotice(errorText(e)), []);
  const reload = useCallback(() => {
    client.conversations().then(setConvs).catch(report);
    client.friends().then(setFriends).catch(report);
    client.friendRequests().then(setRequests).catch(report);
  }, [client, report]);

  useEffect(() => {
    const s = client.connect();
    setSocket(s);
    engine.current ??= createCallEngine(client, s, browserRtc, setCall);
    const events = ['connect', 'conversation:changed', 'friends:changed', 'message:updated', 'receipt:updated'] as const;
    events.forEach((e) => s.on(e as 'connect', reload));
    s.on('message:new', (m) => {
      reload();
      if (m.senderId !== me.id) {
        s.emit('receipt', { conversationId: m.conversationId, seq: m.seq, kind: 'delivered' });
        if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification('Chapp', { body: m.body ?? 'Yeni mesaj' });
        }
      }
    });
    if (typeof Notification !== 'undefined') void Notification.requestPermission();
    reload();
    client.registerDevice().catch(() => undefined);
  }, [client, me.id, reload]);

  const open = async (userId: string) => {
    try {
      const { id } = await client.openDirect(userId);
      reload(); setOpenId(id); setTab('chats');
    } catch (e) { report(e); }
  };
  const current = convs.find((c) => c.id === openId);

  return (
    <div className="flex h-full">
      <aside className={`${current ? 'hidden md:flex' : 'flex'} w-full md:w-80 flex-col border-r border-line bg-panel`}>
        <header className="flex items-center justify-between p-3">
          <div><p className="font-semibold">{me.displayName}</p><p className="text-sm text-muted">@{me.username}</p></div>
          <button className="btn2" onClick={() => setSettings(true)}>Hesap</button>
          <button className="btn2" onClick={() => void client.logout()}>Çıkış</button>
          {settings && <Account client={client} onClose={() => setSettings(false)} />}
        </header>
        <nav className="flex gap-2 px-3 pb-2">
          <button className={tab === 'chats' ? 'btn' : 'btn2'} onClick={() => setTab('chats')}>Sohbetler</button>
          <button className={tab === 'friends' ? 'btn' : 'btn2'} onClick={() => setTab('friends')}>
            Arkadaşlar{requests.incoming.length ? ` (${requests.incoming.length})` : ''}
          </button>
        </nav>
        <div className="flex-1 overflow-y-auto">
          {tab === 'friends' ? (
            <Friends client={client} friends={friends} requests={requests} reload={reload} report={report} onChat={open}
              onGroup={(id) => { reload(); setOpenId(id); setTab('chats'); }} />
          ) : convs.map((c) => (
            <button key={c.id} onClick={() => setOpenId(c.id)}
              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left ${c.id === openId ? 'bg-raised' : ''}`}>
              <span className="min-w-0">
                <span className="block font-medium">{chatName(c, me.id)}</span>
                <span className="block truncate text-sm text-muted">
                  {c.lastMessage ? c.lastMessage.deletedAt ? 'Silindi' : c.lastMessage.body ?? 'Medya' : 'Henüz mesaj yok'}
                </span>
              </span>
              {c.unread > 0 && <span className="rounded-full bg-accent px-2 text-xs">{c.unread}</span>}
            </button>
          ))}
          {tab === 'chats' && !convs.length && <p className="p-4 text-muted">Arkadaşlar sekmesinden birini ekle.</p>}
        </div>
        {notice && <button role="alert" className="p-3 text-left text-sm text-danger" onClick={() => setNotice('')}>{notice} ✕</button>}
      </aside>
      {current && socket ? (
        <ChatView key={current.id} client={client} socket={socket} conv={current} me={me} friends={friends}
          onBack={() => setOpenId(null)} report={report} reload={reload}
          onCall={(kind) => void engine.current?.start(current.id, kind)} />
      ) : <div className="hidden flex-1 place-items-center text-muted md:grid">Bir sohbet seç</div>}
      {call && engine.current && <CallOverlay state={call} engine={engine.current} />}
    </div>
  );
}
