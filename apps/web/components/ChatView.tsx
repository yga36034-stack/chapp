'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChappClient, ChappSocket } from '../../../packages/api-client/src';
import type { CallKind, Conversation, Me, Message, User } from '../../../packages/types/src';
import { Composer } from './Composer';
import { GroupPanel } from './GroupPanel';
import { chatName } from './Home';

interface Props {
  client: ChappClient; socket: ChappSocket; conv: Conversation; me: Me; friends: User[];
  onBack(): void; onCall(kind: CallKind): void; report(e: unknown): void; reload(): void;
}
const merge = (list: Message[], add: Message[]) =>
  [...new Map([...list, ...add].map((m) => [m.id, m])).values()].sort((a, b) => a.seq - b.seq);

export function ChatView({ client, socket, conv, me, friends, onBack, onCall, report, reload }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [typing, setTyping] = useState(false);
  const [settings, setSettings] = useState(false);
  const [more, setMore] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    client.messages(conv.id).then((m) => { setMessages((old) => merge(old, m)); setMore(m.length === 50); }).catch(report);
  }, [client, conv.id, report]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const add = (m: Message) => { if (m.conversationId === conv.id) setMessages((old) => merge(old, [m])); };
    const onTyping = (t: { conversationId: string }) => {
      if (t.conversationId !== conv.id) return;
      setTyping(true); clearTimeout(timer); timer = setTimeout(() => setTyping(false), 2500);
    };
    socket.on('message:new', add); socket.on('message:updated', add); socket.on('typing', onTyping); socket.on('connect', load);
    load();
    return () => {
      socket.off('message:new', add); socket.off('message:updated', add); socket.off('typing', onTyping); socket.off('connect', load);
      clearTimeout(timer);
    };
  }, [socket, conv.id, load]);

  const lastSeq = messages.at(-1)?.seq;
  useEffect(() => {
    if (!lastSeq) return;
    bottom.current?.scrollIntoView();
    const read = () => { if (!document.hidden) socket.emit('receipt', { conversationId: conv.id, seq: lastSeq, kind: 'read' }); };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, [lastSeq, socket, conv.id]);

  const others = conv.members.filter((m) => m.id !== me.id);
  const tick = (m: Message) =>
    others.every((o) => o.lastReadSeq >= m.seq) ? 'okundu' : others.every((o) => o.lastDeliveredSeq >= m.seq) ? 'iletildi' : 'gönderildi';
  const older = () => client.messages(conv.id, messages[0].seq)
    .then((m) => { setMessages((old) => merge(old, m)); setMore(m.length === 50); }).catch(report);

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b border-line bg-panel p-3">
        <button className="btn2 md:hidden" onClick={onBack} aria-label="Geri">←</button>
        {conv.photoUrl && <img src={conv.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover" />}
        <div className="flex-1"><p className="font-semibold">{chatName(conv, me.id)}</p>
          <p className="text-xs text-muted">{typing ? 'yazıyor…' : conv.type === 'group' ? `${conv.members.length} üye` : `@${others[0]?.username}`}</p></div>
        {conv.type === 'direct' ? (<>
          <button className="btn2" onClick={() => onCall('audio')} aria-label="Sesli ara">📞</button>
          <button className="btn2" onClick={() => onCall('video')} aria-label="Görüntülü ara">🎥</button>
        </>) : <button className="btn2" onClick={() => setSettings(!settings)}>Grup ayarları</button>}
      </header>
      {settings && <GroupPanel client={client} conv={conv} me={me} friends={friends} reload={reload} report={report} onLeft={onBack} />}
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {more && <button className="btn2" onClick={older}>Eski mesajlar</button>}
        {messages.map((m) => {
          const mine = m.senderId === me.id;
          const quoted = m.replyToId ? messages.find((x) => x.id === m.replyToId) : null;
          return (
            <div key={m.id} className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
              <div className={`max-w-[80%] break-words rounded-2xl px-3 py-2 ${mine ? 'bg-accentSoft' : 'bg-raised'}`}>
                {conv.type === 'group' && !mine && <p className="text-xs text-accent">{conv.members.find((u) => u.id === m.senderId)?.displayName}</p>}
                {m.replyToId && <p className="mb-1 border-l-2 border-accent pl-2 text-xs text-muted">{quoted?.body ?? 'Yanıtlanan mesaj'}</p>}
                {m.deletedAt ? <i className="text-muted">Bu mesaj silindi</i> : <Content m={m} />}
              </div>
              <p className="text-[11px] text-muted">
                {new Date(m.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                {m.editedAt && ' · düzenlendi'}{mine && ` · ${tick(m)}`}
                {!m.deletedAt && <button className="ml-2 underline" onClick={() => { setReply(m); setEditing(null); }}>yanıtla</button>}
                {mine && !m.deletedAt && m.type === 'text' && <button className="ml-2 underline" onClick={() => { setEditing(m); setReply(null); }}>düzenle</button>}
                {mine && !m.deletedAt && <button className="ml-2 underline" onClick={() => confirm('Silinsin mi?') && client.deleteMessage(m.id).catch(report)}>sil</button>}
              </p>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <Composer client={client} socket={socket} conversationId={conv.id} reply={reply} editing={editing}
        clear={() => { setReply(null); setEditing(null); }} report={report} />
    </section>
  );
}

function Content({ m }: { m: Message }) {
  const a = m.attachments[0];
  if (m.type === 'image' && a) return <a href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt="Fotoğraf" className="max-h-72 rounded-lg" /></a>;
  if (m.type === 'video' && a) return <video src={a.url} controls preload="metadata" className="max-h-72 rounded-lg" />;
  if (m.type === 'voice' && a) return (
    <div>
      <div className="flex h-8 items-end gap-px" aria-hidden>
        {a.waveform?.map((v, i) => <span key={i} className="w-1 rounded bg-accent" style={{ height: `${Math.max(8, v * 100)}%` }} />)}
      </div>
      <audio src={a.url} controls preload="metadata" />
      <p className="text-xs text-muted">{Math.round((a.durationMs ?? 0) / 1000)} sn</p>
    </div>
  );
  if (m.type === 'sticker') return <img src={m.stickerUrl!} alt="Çıkartma" className="h-28 w-28" />;
  if (m.type === 'gif') return <img src={m.gifUrl!} alt="GIF" className="max-h-56 rounded-lg" />;
  return <span className="whitespace-pre-wrap">{m.body}</span>;
}
