'use client';
import { useState } from 'react';
import type { ChappClient } from '../../../packages/api-client/src';
import type { FriendRequest, User } from '../../../packages/types/src';

interface Props {
  client: ChappClient;
  friends: User[];
  requests: { incoming: FriendRequest[]; outgoing: FriendRequest[] };
  reload(): void;
  report(e: unknown): void;
  onChat(userId: string): void;
  onGroup(conversationId: string): void;
}

export function Friends({ client, friends, requests, reload, report, onChat, onGroup }: Props) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const act = (p: Promise<unknown>) => p.then(reload).catch(report);
  return (
    <div className="space-y-4 p-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act(client.invite(name).then(() => setName(''))); }}>
        <input className="input" placeholder="@kullanici_adi" aria-label="Kullanıcı adıyla davet" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn">Davet et</button>
      </form>
      {requests.incoming.map((r) => (
        <div key={r.id} className="flex items-center gap-2">
          <span className="flex-1">@{r.from.username}</span>
          <button className="btn" onClick={() => act(client.respond(r.id, true))}>Kabul</button>
          <button className="btn2" onClick={() => act(client.respond(r.id, false))}>Red</button>
        </div>
      ))}
      {requests.outgoing.map((r) => <p key={r.id} className="text-sm text-muted">@{r.to.username}: yanıt bekleniyor</p>)}
      <ul className="space-y-2">
        {friends.map((u) => (
          <li key={u.id} className="flex items-center gap-2">
            <input type="checkbox" aria-label={`${u.username} gruba ekle`} checked={picked.includes(u.id)}
              onChange={() => setPicked(picked.includes(u.id) ? picked.filter((x) => x !== u.id) : [...picked, u.id])} />
            <span className="flex-1">{u.displayName} <span className="text-sm text-muted">@{u.username}</span></span>
            <button className="btn2" onClick={() => onChat(u.id)}>Yaz</button>
            <button className="btn2" aria-label="Arkadaşlıktan çıkar" onClick={() => confirm('Arkadaşlıktan çıkarılsın mı?') && act(client.unfriend(u.id))}>✕</button>
            <button className="btn2" aria-label="Engelle" onClick={() => confirm('Engellensin mi?') && act(client.block(u.id))}>⛔</button>
          </li>
        ))}
      </ul>
      {picked.length > 0 && (
        <form className="flex gap-2" onSubmit={(e) => {
          e.preventDefault();
          client.createGroup(title, picked).then((g) => { setPicked([]); setTitle(''); onGroup(g.id); }).catch(report);
        }}>
          <input className="input" required placeholder="Grup adı" aria-label="Grup adı" value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className="btn">Grup kur</button>
        </form>
      )}
      <Blocked client={client} act={act} report={report} />
    </div>
  );
}

function Blocked({ client, act, report }: { client: ChappClient; act(p: Promise<unknown>): void; report(e: unknown): void }) {
  const [list, setList] = useState<User[] | null>(null);
  const load = () => client.blocks().then(setList).catch(report);
  return (
    <div className="text-sm">
      <button className="text-muted underline" onClick={load}>Engellenenler</button>
      {list?.map((u) => (
        <p key={u.id} className="flex justify-between">@{u.username}
          <button className="underline" onClick={() => act(client.unblock(u.id).then(load))}>Engeli kaldır</button></p>
      ))}
    </div>
  );
}
